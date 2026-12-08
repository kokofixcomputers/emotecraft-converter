import { describe, expect, it } from "vitest";
import example from "../src/example.json";
import { writeEmotecraft } from "../src/lib/emotecraft";
import { parseGeckoLib } from "../src/lib/geckolib";

/** Strict decoder written from the format spec: throws if any packet isn't consumed exactly. */
function decode(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  let o = 0;
  const u8 = () => view.getUint8(o++);
  const i32 = () => ((o += 4), view.getInt32(o - 4));
  const f32 = () => ((o += 4), view.getFloat32(o - 4));
  const str = () => {
    const n = i32();
    return new TextDecoder().decode(bytes.subarray(o, (o += n)));
  };
  expect([i32(), u8()]).toEqual([8, 0x10]);
  const count = u8();
  const out = { header: [] as string[], head: [] as number[], parts: {} as Record<string, [number, number][][]> };
  for (let p = 0; p < count; p++) {
    const id = u8();
    const version = u8();
    const size = i32();
    const end = o + size;
    if (id === 0x11) out.header = [str(), str(), str()];
    if (id === 0) {
      out.head = [i32(), i32(), i32(), i32(), u8(), i32(), u8(), u8(), u8()];
      const parts = i32();
      for (let i = 0; i < parts; i++) {
        const name = str();
        const axes = ["head", "leftItem", "rightItem"].includes(name) ? 9 : 11;
        out.parts[name] = Array.from({ length: axes }, () => {
          u8();
          return Array.from({ length: i32() }, () => {
            const key: [number, number] = [i32(), f32()];
            u8();
            if (version >= 4) f32();
            return key;
          });
        });
      }
      o += 16;
    }
    if (id === 0x12) { expect(i32()).toBe(size - 4); o = end; }
    expect(o).toBe(end);
  }
  expect(o).toBe(bytes.length);
  return out;
}

const meta = { name: "Upside down", author: "me", description: "" };
const rad = (d: number) => (d * Math.PI) / 180;

describe("writeEmotecraft", () => {
  const [animation] = parseGeckoLib(JSON.stringify(example));
  const file = decode(writeEmotecraft(animation, meta));

  it("writes header and timing", () => {
    expect(file.header).toEqual(['"Upside down"', '""', '"me"']);
    expect(file.head).toEqual([0, 0, 10, 10, 1, 1, 1, 0, 9]);
  });

  it("converts the example", () => {
    expect(Object.keys(file.parts)).toEqual(["head", "torso", "rightArm", "leftArm", "rightLeg", "leftLeg"]);
    const arm = file.parts.rightArm;
    expect(arm.slice(0, 3).map((a) => a[0][1])).toEqual([5, 12, 0]);
    expect(arm[3].map((k) => k[0])).toEqual([0, 1, 5, 10]);
    expect(arm[3][1][1]).toBeCloseTo(rad(30), 5);
    expect(arm[5][0][1]).toBeCloseTo(rad(540), 5);
    expect(file.parts.head[1][0][1]).toBe(16);
  });

  it("applies body rules", () => {
    const [a] = parseGeckoLib(
      '{"animations":{"a":{"bones":{"body":{"position":[16,32,48],"rotation":[10,20,30]}}}}}',
    );
    const body = decode(writeEmotecraft(a, meta)).parts.body;
    expect(body.slice(0, 3).map((x) => x[0][1])).toEqual([-1, 2, 3]);
    expect(body[3][0][1]).toBeCloseTo(rad(-10), 5);
    expect(body[5][0][1]).toBeCloseTo(rad(30), 5);
  });

  it("rejects Molang and non-animation files", () => {
    expect(() => parseGeckoLib('{"animations":{"a":{"bones":{"head":{"rotation":["q.anim_time",0,0]}}}}}')).toThrow(/Molang/);
    expect(() => parseGeckoLib("{}")).toThrow(/animations/);
  });
});
