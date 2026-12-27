import { describe, expect, it } from "vitest";

import { glb } from "./glb.ts";

/** A file with one triangle, positions and normals interleaved, under two nested nodes. */
function file(more: object = {}): ArrayBuffer {
  const binary = new ArrayBuffer(3 * 16 + 8);
  const view = new DataView(binary);
  [[0, 0, 0], [1, 0, 0], [0, 2, 0]].forEach((corner, at) => {
    corner.forEach((n, axis) => view.setFloat32(at * 16 + axis * 4, n, true));
    view.setInt8(at * 16 + 14, 127);
  });
  [0, 1, 2].forEach((v, at) => view.setUint16(48 + at * 2, v, true));
  const document = {
    scenes: [{ nodes: [0] }],
    nodes: [{ children: [1], translation: [0, 0, 5] }, { mesh: 0, scale: [2, 2, 2] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.5, 0.25, 1, 1] }, alphaMode: "MASK" }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
      { bufferView: 0, byteOffset: 12, componentType: 5120, normalized: true, count: 3, type: "VEC3" },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
    ],
    bufferViews: [{ byteLength: 48, byteStride: 16 }, { byteOffset: 48, byteLength: 8 }],
    ...more,
  };
  const text = new TextEncoder().encode(JSON.stringify(document));
  const said = new Uint8Array(Math.ceil(text.length / 4) * 4).fill(32);
  said.set(text);
  const out = new Uint8Array(12 + 8 + said.length + 8 + binary.byteLength);
  const head = new DataView(out.buffer);
  [0x46546c67, 2, out.length, said.length, 0x4e4f534a].forEach((word, at) => head.setUint32(at * 4, word, true));
  out.set(said, 20);
  head.setUint32(20 + said.length, binary.byteLength, true);
  head.setUint32(24 + said.length, 0x004e4942, true);
  out.set(new Uint8Array(binary), 28 + said.length);
  return out.buffer;
}

describe("a .glb file", () => {
  it("opens as its triangles, placed by its nodes, in their colours", async () => {
    const { meshes, parts, hand } = await glb(file());
    expect(meshes).toEqual(["0.0"]);
    expect(parts).toMatchObject([{ mesh: "0.0", colour: [0.5, 0.25, 1], coverage: "cutout" }]);
    expect([...parts[0].place!]).toEqual([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 5, 1]);
    const held: Record<string, unknown> = {};
    hand({ mesh: (name: string, mesh: unknown) => void (held[name] = mesh), texture: () => {} } as never);
    expect(held["0.0"]).toMatchObject({ positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 2, 0]), indices: new Uint32Array([0, 1, 2]), normals: new Int8Array([0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0]) });
  });

  it("is refused with a message if it is another kind of file or needs an unsupported feature", async () => {
    await expect(async () => glb(new ArrayBuffer(64))).rejects.toThrow("no .glb file");
    await expect(async () => glb(file({ extensionsRequired: ["KHR_draco_mesh_compression"] }))).rejects.toThrow("KHR_draco_mesh_compression");
  });

  it("is refused if a node is in two places, or an accessor runs past its bytes", async () => {
    await expect(async () => glb(file({ nodes: [{ children: [1, 1] }, { mesh: 0 }] }))).rejects.toThrow("a node in two places");
    const past = (more: object, view: object = {}) => file({
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", ...more }, { bufferView: 0, byteOffset: 12, componentType: 5120, normalized: true, count: 3, type: "VEC3" }, { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" }],
      bufferViews: [{ byteLength: 48, byteStride: 16, ...view }, { byteOffset: 48, byteLength: 8 }],
    });
    await expect(async () => glb(past({ count: 1e8 }))).rejects.toThrow("truncated or damaged");
    await expect(async () => glb(past({ count: 1e8, type: "VEC9" }))).rejects.toThrow("truncated or damaged");
    await expect(async () => glb(past({ count: 1e8 }, { byteStride: 0 }))).rejects.toThrow("truncated or damaged");
  });
});
