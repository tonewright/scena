import { expect, it } from "vitest";

import { GLTF, SCENA, type Space } from "./mesh.ts";
import { apply, IDENTITY, mirrors } from "../math/matrix.ts";
import { standing, stood } from "./stands.ts";

it("a mesh in any space is turned upright and to the front, and mirrored only if its handedness differs", () => {
  expect(standing(SCENA)).toEqual(IDENTITY);
  const left: Space = { up: "+y", facing: "-z", hand: "left", winding: "cw" };
  for (const [space, up, facing, side] of [[GLTF, [0, 1, 0], [0, 0, 1], 1], [left, [0, 1, 0], [0, 0, -1], -1]] as const) {
    const m = standing(space);
    expect(apply(m, [...up])).toEqual([0, 0, 1, 1]);
    expect(apply(m, [...facing])).toEqual([0, 1, 0, 1]);
    expect(mirrors(m)).toBe(side);
  }
  expect(stood(left, { min: [1, 0, -3], max: [2, 5, 0] })).toEqual({ min: [-2, 0, 0], max: [-1, 3, 5] });
  expect(() => standing({ ...GLTF, facing: "-y" })).toThrow("cannot face -y with +y up");
});
