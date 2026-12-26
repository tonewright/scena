import type { Camera } from "../contract/frame.ts";
import { centreOf, reachOf, type Box } from "../math/box.ts";
import type { Mat4 } from "../math/matrix.ts";
import { cross, dot, plus, scaled, unit, type Vec3 } from "../math/vector.ts";

/** A camera orbiting a point, in Scena's space: Z up, facing +Y. The functions here return a new orbit. */
export type Orbit = {
  /** Angle around the up axis, in radians. π/2 is the front. */
  readonly azimuth: number;
  /** Angle above the horizon, in radians, limited just short of the poles. */
  readonly elevation: number;
  /** 1 as framed; smaller is nearer. */
  readonly distance: number;
  /** The point it looks at. */
  readonly target: Vec3;
  /** Its distance from the target when `distance` is 1. */
  readonly away: number;
};

/** A size, in any unit. */
export type Size = { readonly width: number; readonly height: number };

/** Azimuths for common views. */
export const FRONT = Math.PI / 2;
export const THREE_QUARTER = FRONT + 0.35;
export const SIDE = FRONT + Math.PI / 2;
export const BACK = FRONT + Math.PI;

/** The vertical field of view, in radians. */
export const FIELD = Math.PI / 4;
const HALF = Math.tan(FIELD / 2);
const LEVEL = 0.18;
// At the pole the up axis and the view direction are parallel.
const POLE = Math.PI / 2 - 0.01;
const NEAREST = 0.25;
const FARTHEST = 8;
const ROOM = 1.06;

/** Frame `box` from the front, as large as fits in `free`, a part of the view or all of it. */
export function frame(box: Box, view: Size, free: Size = view): Orbit {
  const angle = { azimuth: FRONT, elevation: LEVEL };
  return { ...angle, distance: 1, target: centreOf(box), away: awayFor(box, angle, view, free) };
}

/** Frame another box from the same angle. */
export function focus(orbit: Orbit, box: Box, view: Size, free: Size = view): Orbit {
  return { ...orbit, distance: 1, target: centreOf(box), away: awayFor(box, orbit, view, free) };
}

/** The same target seen from `azimuth`, at the default elevation. */
export function facing(orbit: Orbit, azimuth: number): Orbit {
  return { ...orbit, azimuth, elevation: LEVEL };
}

/** Turn by these angles, in radians. */
export function turn(orbit: Orbit, azimuth: number, elevation: number): Orbit {
  return { ...orbit, azimuth: orbit.azimuth + azimuth, elevation: clamp(orbit.elevation + elevation, -POLE, POLE) };
}

/** Multiply the distance by `by`, within limits. */
export function zoom(orbit: Orbit, by: number): Orbit {
  return { ...orbit, distance: clamp(orbit.distance * by, NEAREST, FARTHEST) };
}

/** Move the target across the view by pixels, in a view `height` pixels tall. */
export function pan(orbit: Orbit, right: number, down: number, height: number): Orbit {
  const each = (2 * HALF * orbit.away * orbit.distance) / Math.max(height, 1);
  const [aside, above] = axesOf(orbit);
  return { ...orbit, target: plus(orbit.target, plus(scaled(aside, -right * each), scaled(above, down * each))) };
}

/** The camera's position. */
export function eyeOf(orbit: Orbit): Vec3 {
  return plus(orbit.target, scaled(ahead(orbit), -orbit.away * orbit.distance));
}

/**
 * The camera for `orbit` at this aspect ratio. `whole` is the box around everything drawn, so nothing is clipped.
 * `shift` moves the picture, in halves of the view.
 */
export function camera(orbit: Orbit, aspect: number, whole: Box, shift: readonly [number, number] = [0, 0]): Camera {
  return { view: viewOf(orbit), projection: projectionOf(orbit, aspect, whole, shift) };
}

function viewOf(orbit: Orbit): Mat4 {
  const from = eyeOf(orbit);
  const forward = ahead(orbit);
  const [right, up] = axesOf(orbit);
  return new Float32Array([
    right[0], up[0], -forward[0], 0,
    right[1], up[1], -forward[1], 0,
    right[2], up[2], -forward[2], 0,
    -dot(right, from), -dot(up, from), dot(forward, from), 1,
  ]);
}

function projectionOf(orbit: Orbit, aspect: number, whole: Box, [x, y]: readonly [number, number]): Mat4 {
  const away = orbit.away * orbit.distance;
  const middle = centreOf(whole);
  const off = Math.hypot(middle[0] - orbit.target[0], middle[1] - orbit.target[1], middle[2] - orbit.target[2]);
  const far = away + off + reachOf(whole) * 2;
  // Past a ratio of 1 to 500 the depth buffer is too coarse to keep the outline behind the model.
  const near = Math.max(away * 0.01, far / 500, 1e-4);
  const tall = 1 / HALF;
  const range = 1 / (near - far);
  return new Float32Array([tall / Math.max(aspect, 1e-6), 0, 0, 0, 0, tall, 0, 0, -x, -y, (near + far) * range, -1, 0, 0, near * far * range * 2, 0]);
}

/** The distance at which every corner of `box` is in view from this angle, with a small margin. */
function awayFor(box: Box, angle: Pick<Orbit, "azimuth" | "elevation">, view: Size, free: Size): number {
  const [right, up] = axesOf(angle);
  const back = scaled(ahead(angle), -1);
  const off = (room: number) => (ROOM * Math.max(view.height, 1e-6)) / (HALF * Math.max(room, 1e-6));
  let away = 0;
  for (let corner = 0; corner < 8; corner++) {
    const at = [0, 1, 2].map((axis) => ((corner >> axis) & 1 ? 0.5 : -0.5) * (box.max[axis] - box.min[axis])) as unknown as Vec3;
    away = Math.max(away, dot(back, at) + Math.max(Math.abs(dot(right, at)) * off(free.width), Math.abs(dot(up, at)) * off(free.height)));
  }
  return away > 0 && Number.isFinite(away) ? away : reachOf(box) * 2;
}

function ahead({ azimuth, elevation }: Pick<Orbit, "azimuth" | "elevation">): Vec3 {
  return [-Math.cos(azimuth) * Math.cos(elevation), -Math.sin(azimuth) * Math.cos(elevation), -Math.sin(elevation)];
}

function axesOf(orbit: Pick<Orbit, "azimuth" | "elevation">): [Vec3, Vec3] {
  const forward = ahead(orbit);
  const right = unit(cross(forward, [0, 0, 1]));
  return [right, cross(right, forward)];
}

function clamp(value: number, least: number, most: number): number {
  return Math.min(Math.max(value, least), most);
}
