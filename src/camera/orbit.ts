import type { Camera } from "../contract/frame.ts";
import { centreOf, reachOf, type Box } from "../math/box.ts";
import type { Mat4 } from "../math/matrix.ts";
import { cross, dot, plus, scaled, unit, type Vec3 } from "../math/vector.ts";

/** A camera turning about a point, in Scena's space: Z up, facing +Y. Every function here answers a new one. */
export type Orbit = {
  /** Round the up axis, in radians: a quarter turn is the front. */
  readonly azimuth: number;
  /** Above the horizon, in radians, held short of the poles. */
  readonly elevation: number;
  /** 1 as framed, less nearer. */
  readonly distance: number;
  /** What it looks at. */
  readonly target: Vec3;
  /** How far it stands at a distance of 1. */
  readonly away: number;
};

/** A size, in any one unit. */
export type Size = { readonly width: number; readonly height: number };

/** The azimuths a model is seen from. */
export const FRONT = Math.PI / 2;
export const THREE_QUARTER = FRONT + 0.35;
export const SIDE = FRONT + Math.PI / 2;
export const BACK = FRONT + Math.PI;

/** How much is seen from the bottom of a view to its top, in radians. */
export const FIELD = Math.PI / 4;
const HALF = Math.tan(FIELD / 2);
const LEVEL = 0.18;
// At the pole the up axis and the view are one line.
const POLE = Math.PI / 2 - 0.01;
const NEAREST = 0.25;
const FARTHEST = 8;
const ROOM = 1.06;

/** `box` seen from the front, as large as `free` allows: a part of a view of size `view`, or all of it. */
export function frame(box: Box, view: Size, free: Size = view): Orbit {
  const angle = { azimuth: FRONT, elevation: LEVEL };
  return { ...angle, distance: 1, target: centreOf(box), away: awayFor(box, angle, view, free) };
}

/** The same angle on another box. */
export function focus(orbit: Orbit, box: Box, view: Size, free: Size = view): Orbit {
  return { ...orbit, distance: 1, target: centreOf(box), away: awayFor(box, orbit, view, free) };
}

/** The same place seen from `azimuth`, level again. */
export function facing(orbit: Orbit, azimuth: number): Orbit {
  return { ...orbit, azimuth, elevation: LEVEL };
}

/** Turned about its middle, by radians round and up. */
export function turn(orbit: Orbit, azimuth: number, elevation: number): Orbit {
  return { ...orbit, azimuth: orbit.azimuth + azimuth, elevation: clamp(orbit.elevation + elevation, -POLE, POLE) };
}

/** Nearer where `by` is under 1, farther where it is over. */
export function zoom(orbit: Orbit, by: number): Orbit {
  return { ...orbit, distance: clamp(orbit.distance * by, NEAREST, FARTHEST) };
}

/** Slide what it looks at across the view, by pixels of a view `height` tall: the model follows a drag. */
export function pan(orbit: Orbit, right: number, down: number, height: number): Orbit {
  const each = (2 * HALF * orbit.away * orbit.distance) / Math.max(height, 1);
  const [aside, above] = axesOf(orbit);
  return { ...orbit, target: plus(orbit.target, plus(scaled(aside, -right * each), scaled(above, down * each))) };
}

/** Where it stands. */
export function eyeOf(orbit: Orbit): Vec3 {
  return plus(orbit.target, scaled(ahead(orbit), -orbit.away * orbit.distance));
}

/**
 * The camera of `orbit` on a view of `aspect`, wide over tall. `whole` is the box of all that is drawn, so nothing past
 * what is framed is cut off, and `shift` moves the picture across the view in halves of it.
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
  // Past 1 to 500 the depth buffer is too coarse to keep the outline behind the model.
  const near = Math.max(away * 0.01, far / 500, 1e-4);
  const tall = 1 / HALF;
  const range = 1 / (near - far);
  return new Float32Array([tall / Math.max(aspect, 1e-6), 0, 0, 0, 0, tall, 0, 0, -x, -y, (near + far) * range, -1, 0, 0, near * far * range * 2, 0]);
}

/** How far off every corner of `box` is in view from this angle, with a little room round it. */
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
