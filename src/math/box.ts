import { apply, type Mat4 } from "./matrix.ts";
import type { Vec3 } from "./vector.ts";

/** An axis-aligned box, by its minimum and maximum corners. */
export type Box = { readonly min: Vec3; readonly max: Vec3 };

/** The box around `positions`, or around the points that `count` indices name from `first`; null if there are none. */
export function boxOf(positions: Float32Array, indices?: ArrayLike<number>, first = 0, count = Infinity): Box | null {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const end = Math.min(first + count, indices ? indices.length : positions.length / 3);
  for (let i = Math.max(first, 0); i < end; i++) {
    const at = (indices ? indices[i] : i) * 3;
    if (!(at + 2 < positions.length)) continue;
    for (let axis = 0; axis < 3; axis++) {
      const value = positions[at + axis];
      if (value < min[axis]) min[axis] = value;
      if (value > max[axis]) max[axis] = value;
    }
  }
  return min[0] <= max[0] ? ({ min, max } as unknown as Box) : null;
}

/** The box around all of `boxes`; null if there are none. */
export function around(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null;
  const least = (axis: number) => Math.min(...boxes.map((box) => box.min[axis]));
  const most = (axis: number) => Math.max(...boxes.map((box) => box.max[axis]));
  return { min: [least(0), least(1), least(2)], max: [most(0), most(1), most(2)] };
}

/** The box around `box` transformed by `m`; null if a number of either is not finite. */
export function moved(m: Mat4, box: Box): Box | null {
  const corners = new Float32Array(24);
  for (let corner = 0; corner < 8; corner++) {
    const pick = (axis: number) => ((corner >> axis) & 1 ? box.max[axis] : box.min[axis]);
    corners.set(apply(m, [pick(0), pick(1), pick(2)]).slice(0, 3), corner * 3);
  }
  return corners.every(Number.isFinite) ? boxOf(corners) : null;
}

export function centreOf({ min, max }: Box): Vec3 {
  return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
}

/** Half the box's diagonal: the radius of the sphere around it. */
export function radiusOf({ min, max }: Box): number {
  return Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
}

/** The box's longest side, or 1 where it has no size. */
export function reachOf({ min, max }: Box): number {
  const longest = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  return Number.isFinite(longest) && longest > 0 ? longest : 1;
}
