import { describe, expect, it } from "vitest";

import { layoutOf, wordsOf, write } from "./layout.ts";

describe("values in a uniform block", () => {
  it("lie where std140 puts them, after what is there already", () => {
    const { places, words } = layoutOf({ a: "float", b: "vec2", c: "vec3", d: "float", e: "float[3]", f: "vec2", g: "mat4", h: "ivec3", i: "int" }, 4);
    expect(Object.fromEntries([...places].map(([name, { at }]) => [name, at]))).toEqual({ a: 4, b: 6, c: 8, d: 11, e: 12, f: 24, g: 28, h: 44, i: 47 });
    expect([places.get("e")!.stride, words]).toEqual([4, 48]);
  });

  it("are written a row at a stride, whole numbers as whole numbers", () => {
    const layout = layoutOf({ row: "vec3[2]", which: "int" }, 0);
    const words = wordsOf(layout.words);
    write(layout, { row: [1, 2, 3, 4, 5, 6], which: -2 }, words, 0, "It");
    expect([...words.floats.subarray(0, 8)]).toEqual([1, 2, 3, 0, 4, 5, 6, 0]);
    expect(words.ints[8]).toBe(-2);
  });

  it("are refused by name where they are of another length", () => {
    const layout = layoutOf({ colour: "vec3", much: "float" }, 0);
    const told = (values: Record<string, number | number[]>) => () => write(layout, values, wordsOf(layout.words), 0, "The shading silk");
    expect(told({ colour: [1, 2, 3, 4] })).toThrow("The shading silk takes 3 numbers for colour, and was given 4.");
    expect(told({ colour: 1 })).toThrow("The shading silk takes 3 numbers for colour, and was given one.");
    expect(told({ color: [1, 2, 3] })).toThrow("The shading silk declares no value color.");
  });
});
