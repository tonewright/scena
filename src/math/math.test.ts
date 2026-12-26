import { describe, expect, it } from "vitest";

import { boxOf, moved } from "./box.ts";
import { apply, invert, multiply, normalsOf, type Mat4 } from "./matrix.ts";
import { dot, unit, type Vec3 } from "./vector.ts";

const near = (values: Iterable<number>, wanted: readonly number[]) => [...values].forEach((value, at) => expect(value).toBeCloseTo(wanted[at], 5));

/** Slanted, stretched and moved, as nothing about it is square. */
const M: Mat4 = new Float32Array([2, 0, 0.5, 0, 0.3, 1, 0, 0, 0, -0.4, 3, 0, 5, 6, 7, 1]);

describe("a matrix", () => {
  it("is undone by its inverse, and has none if it is singular", () => {
    near(multiply(M, invert(M)!), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    expect(invert(new Float32Array(16))).toBeNull();
  });

  it("transforms a normal so that it stays perpendicular to its plane", () => {
    const [n, along] = [[1, 2, -1] as Vec3, [2, 0, 2] as Vec3];
    const by = normalsOf(M);
    const turned = [0, 1, 2].map((r) => by[r] * n[0] + by[3 + r] * n[1] + by[6 + r] * n[2]) as unknown as Vec3;
    const carried = apply(multiply(M, new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])), along).map((value, axis) => value - (axis < 3 ? M[12 + axis] : 0)) as unknown as Vec3;
    expect(dot(unit(turned), unit(carried))).toBeCloseTo(0, 5);
  });
});

describe("a box", () => {
  it("surrounds the points a range of indices names, and none past the array", () => {
    const points = new Float32Array([0, 0, 0, 1, 2, 3, -4, 5, 6]);
    expect(boxOf(points)).toEqual({ min: [-4, 0, 0], max: [1, 5, 6] });
    expect(boxOf(points, [0, 1, 2, 99], 1, 3)).toEqual({ min: [-4, 2, 3], max: [1, 5, 6] });
    expect(boxOf(points, [], 0)).toBeNull();
  });

  it("surrounds every corner after a transform", () => {
    expect(moved(new Float32Array([0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1]), { min: [0, 0, 0], max: [1, 2, 3] })).toEqual({ min: [8, 0, 0], max: [10, 1, 3] });
  });
});
