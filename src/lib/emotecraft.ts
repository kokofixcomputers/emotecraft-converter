/** Writes .emotecraft files. Layout follows Emotecraft's EmotePacket and LegacyAnimationBinary. All big-endian. */
import type { Animation, Bone, Keyframe } from "./geckolib";

export interface Metadata {
  name: string;
  author: string;
  description: string;
  /** PNG bytes */
  icon?: Uint8Array;
}

const NETWORK_VERSION = 8;
const PURPOSE_FILE = 0x10;
const PACKET_ANIMATION = 0x00;
const PACKET_HEADER = 0x11;
const PACKET_ICON = 0x12;

/** Vanilla ModelPart pivots; positions are stored absolute for these parts. */
const PIVOTS: Record<string, [number, number, number]> = {
  right_arm: [-5, 2, 0],
  left_arm: [5, 2, 0],
  right_leg: [-1.9, 12, 0.1],
  left_leg: [1.9, 12, 0.1],
};

class Writer {
  private out: number[] = [];
  private scratch = new DataView(new ArrayBuffer(4));

  u8(n: number) {
    this.out.push(n & 0xff);
  }
  bool(b: boolean) {
    this.u8(b ? 1 : 0);
  }
  i32(n: number) {
    this.scratch.setInt32(0, n);
    this.flush();
  }
  f32(n: number) {
    this.scratch.setFloat32(0, n);
    this.flush();
  }
  raw(bytes: ArrayLike<number>) {
    for (let i = 0; i < bytes.length; i++) this.out.push(bytes[i]);
  }
  string(s: string) {
    const bytes = new TextEncoder().encode(s);
    this.i32(bytes.length);
    this.raw(bytes);
  }
  bytes() {
    return new Uint8Array(this.out);
  }
  private flush() {
    this.raw(new Uint8Array(this.scratch.buffer));
  }
}

export const toTick = (seconds: number) => Math.floor(seconds * 20 + 1e-4);

export function endTickOf(animation: Animation) {
  return Math.max(1, Math.ceil(animation.length * 20 - 1e-4));
}

function writeAxis(w: Writer, frames: Keyframe[], version: number, convert: (v: number) => number) {
  w.bool(frames.length > 0);
  w.i32(frames.length);
  for (const frame of frames) {
    w.i32(toTick(frame.time));
    w.f32(convert(frame.value));
    w.u8(frame.easing);
    if (version >= 4) w.f32(frame.easingArg ?? NaN);
  }
}

function writePart(w: Writer, name: string, bone: Bone, version: number) {
  const isBody = name === "body";
  const isItem = name === "left_item" || name === "right_item";
  const isCape = name === "cape";
  const pivot = PIVOTS[name] ?? [0, 0, 0];
  // Items store Y and Z swapped.
  const order = isItem ? [0, 2, 1] : [0, 1, 2];

  const negatePosition = [isItem || isCape || isBody, !isBody, isCape];
  order.forEach((source, slot) => {
    const sign = negatePosition[slot] ? -1 : 1;
    writeAxis(w, bone.position[source], version, (v) => (v * sign + pivot[slot]) / (isBody ? 16 : 1));
  });

  const negateRotation = [isItem || isCape || isBody, isItem || isBody, isItem || isCape];
  order.forEach((source, slot) => {
    const sign = negateRotation[slot] ? -1 : 1;
    writeAxis(w, bone.rotation[source], version, (v) => (v * sign * Math.PI) / 180);
  });

  if (name !== "head" && !isItem) {
    writeAxis(w, [], version, (v) => v); // bend direction, no longer supported
    writeAxis(w, bone.bend[0], version, (v) => (v * Math.PI) / 180);
  }

  for (const axis of bone.scale) writeAxis(w, axis, version, (v) => v);
}

const camelCase = (name: string) => name.replace(/_(.)/g, (_, c: string) => c.toUpperCase());

/** Version 4 adds easing arguments; stay on 3 otherwise so older Emotecraft builds can read the file. */
export function formatVersion(animation: Animation): 3 | 4 {
  const hasArgs = [...animation.bones.values()].some((bone) =>
    [bone.position, bone.rotation, bone.scale, bone.bend].some((c) =>
      c.some((list) => list.some((k) => k.easingArg !== null)),
    ),
  );
  return hasArgs ? 4 : 3;
}

function animationPayload(animation: Animation, version: number, uuid: Uint8Array) {
  const w = new Writer();
  const endTick = endTickOf(animation);
  w.i32(0); // current tick
  w.i32(0); // beginTick
  w.i32(endTick);
  w.i32(endTick); // stopTick
  w.bool(animation.loop !== "once");
  // returnTick is stored off by one; "hold" loops on the last frame.
  w.i32(animation.loop === "hold" ? endTick : toTick(animation.loopStart) + 1);
  w.bool(true); // easing belongs to the keyframe being approached (GeckoLib convention)
  w.bool(false); // nsfw
  w.u8(version >= 4 ? 13 : 9); // bytes per keyframe
  w.i32(animation.bones.size);
  for (const [name, bone] of animation.bones) {
    w.string(camelCase(name));
    writePart(w, name, bone, version);
  }
  w.raw(uuid);
  return w.bytes();
}

function headerPayload(meta: Metadata) {
  const w = new Writer();
  // Strings are JSON text components, hence the quotes.
  for (const value of [meta.name, meta.description, meta.author]) w.string(JSON.stringify(value));
  return w.bytes();
}

export function randomUuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytes;
}

export function writeEmotecraft(animation: Animation, meta: Metadata, uuid = randomUuid()): Uint8Array<ArrayBuffer> {
  const version = formatVersion(animation);
  const packets: [id: number, version: number, payload: Uint8Array][] = [
    [PACKET_ANIMATION, version, animationPayload(animation, version, uuid)],
    [PACKET_HEADER, 1, headerPayload(meta)],
  ];
  if (meta.icon) {
    const w = new Writer();
    w.i32(meta.icon.length);
    w.raw(meta.icon);
    packets.push([PACKET_ICON, 0x12, w.bytes()]);
  }

  const file = new Writer();
  file.i32(NETWORK_VERSION);
  file.u8(PURPOSE_FILE);
  file.u8(packets.length);
  for (const [id, packetVersion, payload] of packets) {
    file.u8(id);
    file.u8(packetVersion);
    file.i32(payload.length);
    file.raw(payload);
  }
  return file.bytes();
}

/** Keyframes closer than 1 tick (50 ms) land on the same tick. */
export function countTickCollisions(animation: Animation) {
  let collisions = 0;
  for (const bone of animation.bones.values()) {
    for (const channel of [bone.position, bone.rotation, bone.scale, bone.bend]) {
      for (const list of channel) collisions += list.length - new Set(list.map((k) => toTick(k.time))).size;
    }
  }
  return collisions;
}
