import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { GLTF } from "../../src/index.ts";
import { read } from "../../src/wire/index.ts";

/** A payload built by hand: each entry is a tag, its item and its bytes. */
function laid(entries: readonly (readonly [tag: string, of: number, bytes: Uint8Array])[]): ArrayBuffer {
  const head = 8 + entries.length * 16;
  const out = new Uint8Array(entries.reduce((sum, [, , bytes]) => sum + Math.ceil(bytes.length / 4) * 4, head));
  const view = new DataView(out.buffer);
  const text = new TextEncoder();
  out.set(text.encode("SCNA"));
  view.setUint16(4, 1, true);
  view.setUint16(6, entries.length, true);
  let at = head;
  entries.forEach(([tag, of, bytes], n) => {
    out.set(text.encode(tag), 8 + n * 16);
    [of, at, bytes.length].forEach((word, i) => view.setUint32(12 + n * 16 + i * 4, word, true));
    out.set(bytes, at);
    at += Math.ceil(bytes.length / 4) * 4;
  });
  return out.buffer;
}

/** The payload `crates/scena-wire/tests/payload.rs` wrote. */
const written = () => new Uint8Array(readFileSync(new URL("./payload.bin", import.meta.url))).buffer;

describe("a payload the crate wrote", () => {
  it("is read as the meshes, keys and textures that were added", () => {
    const { meshes, keys, textures, own } = read(written());
    const body = meshes.get("body")!;
    expect([...meshes.keys()]).toEqual(["body", "card ✦"]);
    expect(body.space).toEqual({ up: "+z", facing: "-y", hand: "left", winding: "cw" });
    expect([...body.positions.subarray(6, 9)]).toEqual([1, 0.5, 2]);
    expect([...body.indices]).toEqual([0, 1, 2, 0, 2, 3]);
    expect([body.normals, body.tangents, body.uvs, body.uvs2, body.colours].map((one) => [...one!.subarray(one!.length - 4)])).toEqual([[0, 127, 0, 0], [127, 0, 0, -127], [1, 1, 0, 1], [0.5, 0.25, 0.5, 0.25], [255, 128, 0, 64]]);
    expect([[...body.skin!.joints.subarray(24)], [...body.skin!.weights.subarray(24)]]).toEqual([[1, 2, 0, 0, 0, 0, 0, 300], [200, 50, 0, 0, 0, 0, 0, 5]]);
    expect(body.box).toEqual({ min: [-1, 0, 0], max: [1, 0.5, 2] });
    expect(meshes.get("card ✦")).toMatchObject({ space: GLTF, normals: undefined, skin: undefined });

    const [smile] = keys.get("body")!;
    expect([smile.name, [...smile.vertices], [...smile.deltas], [...smile.facing!.subarray(8)]]).toEqual(["smile", [1, 3], [0, 0.5, 0, 0.25, 0, 0], [0, 0, 127, 0, 0, 127, 0, 127]]);
    expect(keys.get("card ✦")!.map(({ name, facing }) => [name, facing])).toEqual([["wide", undefined]]);

    expect(textures.get("skin")).toMatchObject({ format: "bc1", width: 4, height: 8, levels: 2, drawn: [4, 4], srgb: false, keep: { channel: 2, from: 0.75 }, wrap: "repeat" });
    expect([...textures.get("skin")!.data]).toEqual(Array.from({ length: 24 }, (_, at) => at));
    expect(textures.get("dot")).toMatchObject({ format: "rgba8", drawn: undefined, srgb: true, keep: undefined, wrap: "clamp" });
    expect([[...own("xtra", 7)!], own("xtra")]).toEqual([[9, 8, 7], null]);
  });

  it("is refused, not half read, if it is truncated, of another version or not a payload", () => {
    const whole = written();
    for (let length = 0; length < whole.byteLength - 3; length += 7) expect(() => read(whole.slice(0, length)), `${length} bytes`).toThrow(/not a Scena payload|truncated/);
    new DataView(whole).setUint16(4, 2, true);
    expect(() => read(whole)).toThrow("has version 2");
    const name = [ "NAME", 0, new TextEncoder().encode("a") ] as const;
    expect(() => read(laid([name, ["MESH", 0, new Uint8Array(4)]]))).toThrow("truncated");
    expect(() => read(laid([name, ["TEX ", 0, new Uint8Array(8)], ["TXL ", 0, new Uint8Array(4)]]))).toThrow("truncated");
    const dot = (reading: number) => laid([name, ["TEX ", 0, new Uint8Array(new Uint32Array([0, 1, 1, 1, 1, 1, reading, 0]).buffer)], ["TXL ", 0, new Uint8Array(4)]]);
    expect(read(dot(4 << 4)).textures.get("a")!.keep!.channel).toBe(3);
    expect(() => read(dot(5 << 4))).toThrow("truncated");
    const triangle = [["MESH", 0, new Uint8Array(new Uint32Array([0x24, 0, 0, 0, 0, 0, 0]).buffer)], ["POS ", 0, new Uint8Array(12)], ["IDX ", 0, new Uint8Array(12)]] as const;
    expect(read(laid([name, ...triangle])).meshes.get("a")!.skin).toBeUndefined();
    expect(() => read(laid([name, ...triangle, ["JNT ", 0, new Uint8Array(16)]]))).toThrow("truncated");
  });

  it("is refused if its entries share bytes, which could take many times its memory", () => {
    const item = (of: number) => [["NAME", of, new Uint8Array(400)], ["KEY ", of, new Uint8Array(0)], ["KVTX", of, new Uint8Array(0)], ["KDLT", of, new Uint8Array(0)]] as const;
    const bytes = laid([0, 1, 2, 3].flatMap(item));
    expect(read(bytes).keys.get("")).toHaveLength(4);
    const view = new DataView(bytes);
    for (const of of [0, 1, 2, 3]) [264, 1600].forEach((word, i) => view.setUint32(8 + of * 4 * 16 + 8 + i * 4, word, true));
    expect(() => read(bytes)).toThrow("truncated");
  });

  it("skips a tag it does not know, on an item without a name too", () => {
    expect(read(laid([["NEW ", 3, new Uint8Array(4)]])).meshes.size).toBe(0);
  });
});
