import { describe, expect, it } from "vitest";

import type { Key } from "../contract/mesh.ts";
import { reshaped, Shape } from "./shape.ts";

const COUNT = 6000;
const rest = Float32Array.from({ length: COUNT * 3 }, (_, at) => at % 7);
const faces = { normals: new Int8Array(COUNT * 4).fill(1), tangents: new Int8Array(COUNT * 4).fill(2) };
const key = (name: string, vertices: readonly number[], by: number, facing?: number): Key => ({
  name, vertices: Uint32Array.from(vertices), deltas: new Float32Array(vertices.length * 3).fill(by), facing: facing === undefined ? undefined : new Int8Array(vertices.length * 8).fill(facing),
});

/** The rest positions with every range written over them, as the GPU has them. */
function worn(shape: Shape, weights: Record<string, number>, onto: Float32Array = rest.slice()): Float32Array {
  for (const { first, positions } of shape.at(new Map(Object.entries(weights)))) onto.set(positions, first * 3);
  return onto;
}

describe("shape keys", () => {
  it("add up over the rest positions, and change nothing at weight 0", () => {
    const shape = new Shape(rest, faces, [key("a", [1, 2, 3], 1), key("b", [3, 4], 10)]);
    const held = worn(shape, { a: 0.5, b: 2 });
    expect([1, 3, 4, 5].map((v) => held[v * 3] - rest[v * 3])).toEqual([0.5, 20.5, 20, 0]);
    expect(worn(shape, {}, held)).toEqual(rest);
  });

  it("give a caller the positions the GPU has", () => {
    const keys = [key("a", [1, 2, 3], 1), key("b", [4, 3], 10)];
    const weights = { a: 0.5, b: 2 };
    expect(reshaped(rest, keys, new Map(Object.entries(weights)))).toEqual(worn(new Shape(rest, faces, keys), weights));
  });

  it("upload only the vertices a changed weight moves", () => {
    const shape = new Shape(rest, faces, [key("low", [0, 1], 1), key("high", [5000, 5001], 1), key("split", [10, 4000], 1)]);
    const sent = (weights: Record<string, number>) => shape.at(new Map(Object.entries(weights))).map(({ first, positions }) => [first, positions.length / 3]);
    expect(sent({ low: 1 })).toEqual([[0, 2]]);
    expect(sent({ low: 1 })).toEqual([]);
    expect(sent({ low: 1, high: 1 })).toEqual([[5000, 2]]);
    expect(sent({ low: 1, high: 1, split: 1 })).toEqual([[10, 1], [4000, 1]]);
  });

  it("batch adjacent moves but keep partial edits local", () => {
    const count = 20_000;
    const shape = new Shape(new Float32Array(count * 3), faces, [key("cloth", Array.from({ length: count }, (_, i) => i), 1)]);
    const weights = new Map([["cloth", 1]]);
    const first = shape.at(weights);
    expect(first).toHaveLength(1);
    expect(first[0].positions.length).toBe(count * 3);
    shape.write("cloth", { from: count - 1, deltas: new Float32Array([3, 0, 0]) });
    const [last] = shape.at(weights);
    expect(last.first).toBeGreaterThan(0);
    expect(last.positions.at(-3)).toBe(3);
  });

  it("replace normals at any weight, and restore them at 0", () => {
    const shape = new Shape(rest, faces, [key("a", [1, 2], 1, 9)]);
    const [{ facing }] = shape.at(new Map([["a", 0.1]]));
    expect([[...facing!.normals], [...facing!.tangents]]).toEqual([Array(8).fill(9), Array(8).fill(9)]);
    expect([...shape.at(new Map())[0].facing!.tangents]).toEqual(Array(8).fill(2));
  });

  it("are applied again where one was overwritten, and only there", () => {
    const long = Array.from({ length: 5000 }, (_, at) => at);
    const shape = new Shape(rest, faces, [key("cloth", long, 0), key("far", [5900], 1)]);
    worn(shape, { cloth: 1, far: 1 });
    shape.write("cloth", { from: 2, deltas: new Float32Array([7, 7, 7]) });
    const again = shape.at(new Map([["cloth", 1], ["far", 1]]));
    expect(again.map(({ first }) => first)).toEqual([0]);
    expect(again[0].positions[6] - rest[6]).toBe(7);
    expect(() => shape.write("cloth", { from: 4999, deltas: new Float32Array(6) })).toThrow("has 5000 moves, and 4999 to 5001");
    expect(() => shape.write("cloth", { from: 0, deltas: new Float32Array(4) })).toThrow("moves 1 vertices and has 4 numbers of deltas");
    expect(() => shape.write("cloth", { from: 0, deltas: new Float32Array(3), facing: new Int8Array(9) })).toThrow("9 numbers of facing");
    expect(() => shape.write("none", { from: 0, deltas: new Float32Array(3) })).toThrow("No key is named none");
  });
});
