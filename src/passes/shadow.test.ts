import { expect, it } from "vitest";

import { apply } from "../math/matrix.ts";
import { plus, scaled, unit, type Vec3 } from "../math/vector.ts";
import { toShadow } from "./shadow.ts";

it.each([[[0.5, 0.6, 0.6]], [[0, 1, 0]], [[0, 0, -1]]] as [Vec3][])("a sphere is all in the light's view from %o, nearest where the light is", (from) => {
  const [centre, radius] = [[3, -2, -40] as Vec3, 1.5];
  const m = toShadow(centre, radius, from);
  const depth = (point: Vec3) => {
    const [x, y, z, w] = apply(m, point);
    expect(w).toBe(1);
    for (const each of [x, y, z]) expect(Math.abs(each)).toBeLessThanOrEqual(1);
    return z;
  };
  const way = unit(from);
  expect(depth(plus(centre, scaled(way, radius)))).toBeLessThan(depth(centre));
  expect(depth(centre)).toBeLessThan(depth(plus(centre, scaled(way, -radius))));
});
