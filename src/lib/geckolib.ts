/** Parses Blockbench / GeckoLib animation JSON, following PlayerAnimationLibrary's AnimationLoader. */

export const CHANNELS = ["position", "rotation", "scale", "bend"] as const;
export type Channel = (typeof CHANNELS)[number];

export interface Keyframe {
  /** seconds */
  time: number;
  /** JSON units: degrees, pixels or scale factor */
  value: number;
  easing: number;
  easingArg: number | null;
}

/** channel -> [x, y, z] keyframe lists (bend only uses x) */
export type Bone = Record<Channel, [Keyframe[], Keyframe[], Keyframe[]]>;

export type Loop = "once" | "loop" | "hold";

export interface Animation {
  name: string;
  loop: Loop;
  /** seconds to return to when looping */
  loopStart: number;
  /** seconds */
  length: number;
  /** keyed by snake_case bone name */
  bones: Map<string, Bone>;
  warnings: string[];
}

/** Easing ids from PlayerAnimationLibrary's EasingType. */
const EASINGS: Record<string, number> = { linear: 0, constant: 1, step: 37 };
const FAMILIES: [string, number][] = [
  ["sine", 6], ["cubic", 9], ["quad", 12], ["quart", 15], ["quint", 18],
  ["expo", 21], ["circ", 24], ["back", 27], ["elastic", 30], ["bounce", 33],
];
for (const [family, id] of FAMILIES) {
  ["easein", "easeout", "easeinout"].forEach((mode, i) => (EASINGS[mode + family] = id + i));
}

export const PLAYER_BONES = [
  "head", "body", "torso", "right_arm", "left_arm", "right_leg", "left_leg",
  "right_item", "left_item", "cape",
];

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

const snakeCase = (name: string) => name.replace(/([A-Z])/g, "_$1").toLowerCase().replace(/^_/, "");

function emptyBone(): Bone {
  return { position: [[], [], []], rotation: [[], [], []], scale: [[], [], []], bend: [[], [], []] };
}

function toNumber(raw: unknown, where: string): number {
  const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  if (typeof n !== "number" || !Number.isFinite(n)) {
    throw new Error(`${where}: "${String(raw)}" is not a number. Molang expressions can't be stored in .emotecraft.`);
  }
  return n;
}

function easingId(name: unknown, where: string, warnings: Set<string>): number {
  if (name === undefined) return 0;
  const key = String(name).toLowerCase().replace(/_/g, "");
  const id = EASINGS[key] ?? EASINGS[`ease${key}`];
  if (id === undefined) {
    warnings.add(`${where}: easing "${String(name)}" isn't supported, using linear.`);
    return 0;
  }
  return id;
}

interface RawFrame {
  time: number;
  data: unknown;
}

/** Normalises every keyframe shape Blockbench emits into a list of {time, data}. */
function rawFrames(element: unknown, where: string): RawFrame[] {
  if (element === undefined || element === null) return [];
  if (typeof element !== "object") return [{ time: 0, data: [element, element, element] }];
  if (Array.isArray(element)) return [{ time: 0, data: element }];
  const obj = element as Json;
  if ("vector" in obj || "value" in obj) return [{ time: 0, data: obj }];

  const frames: RawFrame[] = [];
  for (const [key, data] of Object.entries(obj)) {
    if (key === "easing" || key === "easingArgs" || key === "lerp_mode") continue;
    const time = Number(key);
    if (!Number.isFinite(time) || time < 0) throw new Error(`${where}: invalid keyframe time "${key}".`);
    if (isObject(data) && !("vector" in data) && !("value" in data)) {
      // Bedrock style {pre, post}
      const unwrap = (v: unknown) => (isObject(v) ? v.vector : v);
      if (data.pre !== undefined) {
        frames.push({
          time: time === 0 ? 0 : time - 0.001,
          data: { vector: unwrap(data.pre), easing: data.easing, easingArgs: data.easingArgs },
        });
      }
      if (data.post !== undefined) {
        frames.push({ time, data: { vector: unwrap(data.post), easing: data.lerp_mode } });
      }
      if (data.pre === undefined && data.post === undefined) {
        throw new Error(`${where} @ ${key}s: keyframe has no vector, pre or post.`);
      }
    } else {
      frames.push({ time, data });
    }
  }
  return frames.sort((a, b) => a.time - b.time);
}

function readChannel(element: unknown, target: Keyframe[][], where: string, warnings: Set<string>) {
  const frames = rawFrames(element, where);
  for (const { time, data } of frames) {
    const obj = isObject(data) ? data : undefined;
    let vector: unknown = obj ? (obj.vector ?? obj.value) : data;
    if (!Array.isArray(vector)) vector = [vector];
    const values = vector as unknown[];
    target.forEach((list, axis) => {
      if (axis >= values.length) return;
      const raw = values[axis];
      if (raw === "pal.disabled" || raw === "pal.skip") return;
      const suffix = "XYZ"[axis];
      const args = (obj?.[`easingArgs${suffix}`] ?? obj?.easingArgs) as unknown;
      const easing = easingId(obj?.[`easing${suffix}`] ?? obj?.easing ?? obj?.lerp_mode, where, warnings);
      list.push({
        time,
        value: toNumber(raw, where),
        easing,
        easingArg: Array.isArray(args) && args.length > 0 ? toNumber(args[0], where) : null,
      });
    });
  }
  // A lone keyframe is a static pose: easing is meaningless.
  for (const list of target) {
    if (list.length === 1) list[0] = { ...list[0], easing: 0, easingArg: null };
  }
}

function readAnimation(name: string, raw: unknown): Animation {
  if (!isObject(raw)) throw new Error(`Animation "${name}" is not an object.`);
  const warnings = new Set<string>();
  const bones = new Map<string, Bone>();
  const boneFor = (key: string) => {
    let bone = bones.get(key);
    if (!bone) bones.set(key, (bone = emptyBone()));
    return bone;
  };

  for (const [rawName, data] of Object.entries(isObject(raw.bones) ? raw.bones : {})) {
    if (!isObject(data)) continue;
    let boneName = snakeCase(rawName);
    const where = `${name} / ${rawName}`;

    // Older exporters use a separate "<part>_bend" bone; rotation.x is the bend angle.
    if (boneName.endsWith("_bend")) {
      boneName = boneName.slice(0, -"_bend".length);
      // The legacy format carries the torso bend on "body".
      if (boneName === "torso") boneName = "body";
      readChannel(data.rotation, [boneFor(boneName).bend[0]], where, warnings);
      continue;
    }

    if (!PLAYER_BONES.includes(boneName)) {
      warnings.add(`Bone "${rawName}" isn't a player part. It is written as is, and the game will likely ignore it.`);
    }
    const bone = boneFor(boneName);
    for (const channel of CHANNELS) {
      const target = channel === "bend" ? [bone.bend[0]] : bone[channel];
      readChannel(data[channel], target, `${where} / ${channel}`, warnings);
    }
  }

  for (const [boneName, bone] of bones) {
    if (bone.bend[0].length && ["head", "right_item", "left_item"].includes(boneName)) {
      warnings.add(`"${boneName}" can't bend, so its bend keyframes are dropped.`);
    }
  }

  const lastKeyframe = Math.max(
    0,
    ...[...bones.values()].flatMap((b) => CHANNELS.flatMap((c) => b[c].flatMap((l) => l.map((k) => k.time)))),
  );
  const length = raw.animation_length === undefined ? lastKeyframe : toNumber(raw.animation_length, name);

  let loop: Loop = raw.loop === true || raw.loop === "true" || raw.loop === "loop" ? "loop" : "once";
  if (raw.loop === "hold_on_last_frame") loop = "hold";
  let loopStart = 0;
  if (raw.loopTick !== undefined) {
    loop = "loop";
    loopStart = toNumber(raw.loopTick, name);
    if (loopStart < 0 || loopStart > length) throw new Error(`${name}: loopTick must be within the animation.`);
  }

  if (bones.size === 0) warnings.add("This animation has no bones.");

  return { name, loop, loopStart, length, bones, warnings: [...warnings] };
}

export function parseGeckoLib(text: string): Animation[] {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^﻿/, ""));
  } catch (e) {
    throw new Error(`Not valid JSON: ${(e as Error).message}`);
  }
  if (!isObject(json) || !isObject(json.animations)) {
    throw new Error('Expected a GeckoLib / Bedrock file with a top-level "animations" object.');
  }
  const animations = Object.entries(json.animations).map(([name, raw]) => readAnimation(name, raw));
  if (animations.length === 0) throw new Error('The "animations" object is empty.');
  return animations;
}
