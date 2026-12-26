import { describe, expect, it } from "vitest";

import { type Box } from "../math/box.ts";
import { apply, multiply } from "../math/matrix.ts";
import type { Vec3 } from "../math/vector.ts";
import * as orbit from "./orbit.ts";

const BOX: Box = { min: [-0.4, -0.3, 0], max: [0.4, 0.3, 1.8] };
const VIEW = { width: 300, height: 400 };

function seen(at: orbit.Orbit, point: Vec3, view: orbit.Size = VIEW): number[] {
  const { view: eye, projection } = orbit.camera(at, view.width / view.height, BOX);
  const [x, y, z, w] = apply(multiply(projection, eye), point);
  return [x / w, y / w, z / w];
}

const corners = Array.from({ length: 8 }, (_, at): Vec3 => [0, 1, 2].map((axis) => BOX[(at >> axis) & 1 ? "max" : "min"][axis]) as unknown as Vec3);
const reach = (at: orbit.Orbit, axis: number, view?: orbit.Size) => Math.max(...corners.map((corner) => Math.abs(seen(at, corner, view)[axis])));

describe("an orbit", () => {
  it.each([VIEW, { width: 900, height: 200 }, { width: 80, height: 400 }])("frames every corner of a box, close to the edge, on a view of %o", (view) => {
    for (const at of [orbit.frame(BOX, view), orbit.focus(orbit.turn(orbit.frame(BOX, view), 1, 0.9), BOX, view)]) {
      const most = Math.max(reach(at, 0, view), reach(at, 1, view));
      expect(most).toBeLessThan(1);
      expect(most).toBeGreaterThan(0.85);
    }
  });

  it("looks from the front: up is up, and the model's left is on the right", () => {
    const at = orbit.frame(BOX, VIEW);
    expect(seen(at, [0, 0, 1.8])[1]).toBeGreaterThan(seen(at, [0, 0, 0])[1]);
    expect(seen(at, [-0.4, 0, 1])[0]).toBeGreaterThan(seen(at, [0.4, 0, 1])[0]);
    expect(seen(at, [0, 0.3, 1])[2]).toBeLessThan(seen(at, [0, -0.3, 1])[2]);
  });

  it("pans so that what is under the pointer follows it", () => {
    const at = orbit.frame(BOX, VIEW);
    const centre: Vec3 = [0, 0, 0.9];
    const [x, y] = seen(orbit.pan(at, 30, -20, VIEW.height), centre);
    expect((x / 2) * VIEW.width).toBeCloseTo(30, 0);
    expect((-y / 2) * VIEW.height).toBeCloseTo(-20, 0);
  });

  it("stops short of the poles, and stays between its nearest and farthest distance", () => {
    const at = orbit.frame(BOX, VIEW);
    expect(Math.abs(orbit.turn(at, 0, -9).elevation)).toBeLessThan(Math.PI / 2);
    expect([orbit.zoom(at, 0).distance, orbit.zoom(at, 1e9).distance]).toEqual([0.25, 8]);
  });
});
