import { expect, it } from "vitest";

import { GLTF, SCENA, type Space } from "../contract/mesh.ts";
import { apply, IDENTITY, mirrors } from "../math/matrix.ts";
import { standing } from "./geometry.ts";

it("a mesh of any space stands up, facing the front, mirrored only where its hand is the other", () => {
  expect(standing(SCENA)).toEqual(IDENTITY);
  const left: Space = { up: "+y", facing: "-z", hand: "left", winding: "cw" };
  for (const [space, up, facing, side] of [[GLTF, [0, 1, 0], [0, 0, 1], 1], [left, [0, 1, 0], [0, 0, -1], -1]] as const) {
    const m = standing(space);
    expect(apply(m, [...up])).toEqual([0, 0, 1, 1]);
    expect(apply(m, [...facing])).toEqual([0, 1, 0, 1]);
    expect(mirrors(m)).toBe(side);
  }
  expect(() => standing({ ...GLTF, facing: "-y" })).toThrow("cannot face -y with +y up");
});
