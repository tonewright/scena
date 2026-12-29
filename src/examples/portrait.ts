import { GLTF, type Mesh } from "../contract/mesh.ts";
import type { Texture } from "../contract/texture.ts";
import type { Vec3 } from "../math/vector.ts";
import { complexion, strands } from "./paint.ts";

type Part = {
  kind: "skin" | "hair" | "coat" | "trim" | "gem";
  mesh: Mesh;
  colour: Vec3;
  paint?: Texture;
};

type Form = (t: number) => readonly [x: number, y: number, z: number, width: number, depth: number];
const { PI, sin, cos, max, exp } = Math;

function model(form: Form, face: boolean, slope: number): Mesh {
  const positions = [], normals = [], tangents = [], indices = [], uvs = [];
  const rows = face ? 96 : 40, sides = face ? 140 : 36;
  const point = (angle: number, t: number): Vec3 => {
    const [cx, cy, cz, w, d] = form(t);
    const x = w * sin(angle), y = cy + slope * x;
    const nose = face ? 0.024 * exp(-250 * x * x - 115 * (y + 0.34) ** 2) : 0;
    return [cx + x, y, cz + d * cos(angle) + nose];
  };
  const unit = (x: number, y: number, z: number) => {
    const k = 127 / max(1e-10, Math.hypot(x, y, z));
    return [Math.round(k * x), Math.round(k * y), Math.round(k * z)];
  };
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    for (let i = 0; i <= sides; i++) {
      const u = i / sides;
      const angle = (u - 0.5) * 2 * PI;
      const [x, y, z] = point(angle, t);
      positions.push(x, y, z);
      const a = point(angle - 0.001, t), b = point(angle + 0.001, t);
      const c = point(angle, max(t - 0.001, 0)), e = point(angle, Math.min(1, t + 0.001));
      const [ax, ay, az] = b.map((v, j) => a[j] - v);
      const [bx, by, bz] = e.map((v, j) => v - c[j]);
      normals.push(...unit(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx), 0);
      if (!face) tangents.push(...unit(bx, by, bz), 127);
      if (face) uvs.push(0.5 + x / 1.65, 0.5 - y / 2.06);
      else uvs.push(t, u);
      const k = row * (sides + 1) + i;
      if (i < sides && row < rows) indices.push(k, k + sides + 1, k + 1, k + 1, k + sides + 1, k + sides + 2);
    }
  }
  return {
    space: GLTF, positions: Float32Array.from(positions), normals: Int8Array.from(normals),
    tangents: face ? undefined : Int8Array.from(tangents), indices: Uint32Array.from(indices), uvs: Float32Array.from(uvs),
  };
}

/** A generated bust with a painted face, hair, coat and jewellery. Call in a browser with a 2D canvas. */
export function portrait(): readonly Part[] {
  const parts: Part[] = [];
  const hair = strands();
  const white = [1, 1, 1] as const;
  const gold = [1.5, 0.86, 0.34] as const;
  const ink = [0.038, 0.047, 0.136] as const;
  const skin = [1, 0.72, 0.61] as const;
  function add(kind: Part["kind"], colour: Vec3, form: Form, paint?: Texture, slope = 0) {
    parts.push({ kind, colour, mesh: model(form, kind === "skin" && !!paint, slope), paint });
  }
  function bead(kind: Part["kind"], colour: Vec3, x: number, y: number, z: number, w: number, h: number, d: number) {
    add(kind, colour, t => {
      const r = max(0.001, sin(PI * t));
      return [x, y + h * cos(t * PI), z, w * r, d * r];
    });
  }
  add("skin", white, t => {
    const a = (t * 0.998 + 0.001) * PI;
    const jaw = 1 - 0.42 * max(0, -cos(a)) ** 1.7;
    return [0, cos(a), 0.19 * t, 0.835 * sin(a) * jaw, 0.696 * sin(a)];
  }, complexion());
  add("skin", skin, t => [0, -0.61 - 0.78 * t, 0, 0.27 + 0.12 * t ** 5, 0.29]);
  add("coat", ink, t => [0, -1.11 - t, 0, 0.3 + 1.48 * sin(t * PI * 0.7) ** 2, 0.32 + t * 0.35]);
  for (const y of [-1.12, -1.23]) {
    add("trim", gold, t => [0, y - 0.018 * t, 0, 0.307 + 0.6 * (-y - 1.1), 0.349 + 0.36 * (-y - 1.1)]);
  }
  bead("trim", gold, 0, -1.26, 0.417, 0.119, 0.17, 0.045);
  bead("gem", [0.03, 1.25, 1.54], 0, -1.26, 0.444, 0.089, 0.13, 0.058);
  bead("hair", [0.065, 0.1, 0.27], 0, 0.233, -0.34, 1.01, 0.959, 0.824);
  function lock(start: Vec3, control: Vec3, end: Vec3, width: number, colour: Vec3, tilt = 0) {
    add("hair", colour, t => {
      const at = (i: number) => (1 - t) ** 2 * start[i] + 2 * t * (1 - t) * control[i] + t * t * end[i];
      const r = width * (0.002 + sin(PI * t) ** 0.7) * (1.42 - 0.93 * t);
      return [at(0), at(1), at(2), r, 0.55 * r];
    }, hair, tilt);
  }
  for (const s of [1, -1]) {
    for (let i = 0; i < 6; i++) {
      const extent = 1.07 + 0.12 * i;
      lock([s * 0.22, 1.09, -0.14], [s * extent, 0.48, -0.69], [s * (1.46 - 0.22 * i), -1.48 - 0.11 * i, -0.4],
        0.34, [0.16, 0.18 + i * 0.04, 0.55 + i * 0.06]);
    }
    bead("skin", skin, s * 0.771, -0.28, 0.04, 0.114, 0.19, 0.096);
    lock([0, 1.18, 0.08], [s * 1.26, 0.82, 0.56], [s * 0.79, -0.84, 0.23], 0.262, [0.58, 0.75, 1], 0.37 * s);
    lock([s * 0.17, 1.13, 0.21], [s * 1.22, -0.04, 0.66], [s * 0.61, -1.38, 0.49], 0.156, white);
    lock([s * 0.2, 1.08, 0.19], [s * 0.99, -0.73, 0.6], [s * 1.44, -0.92, 0.46], 0.092, white);
    lock([s * 0.24, 1.1, 0.39], [s * 0.92, 0.02, 0.78], [s * 0.64, -0.41, 0.58], 0.102, white);
    lock([s * 0.11, 1.148, 0.242], [s * 0.895, 0.29, 0.84], [s * 0.566, -0.84, 0.64], 0.032, [1.32, 1.18, 1.67]);
    lock([s * 0.16, 1.135, 0.142], [s * 1.27, -1.02, 0.4], [s * 1.48, -0.41, 0.41], 0.035, white);
    lock([s * 0.34, 1.02, 0.321], [s * 1.67, -0.83, 0.47], [s * 0.96, -1.15, 0.32], 0.025, white);
    bead("trim", gold, s * 0.876, -0.424, 0.61, 0.045, 0.046, 0.042);
    bead("trim", gold, s * 0.876, -0.57, 0.61, 0.009, 0.127, 0.009);
    bead("gem", [0.18, 1.45, 1.65], s * 0.876, -0.726, 0.61, 0.03, 0.083, 0.04);
    add("coat", [0.53, 0.68, 0.97], t => [s * (0.42 + 0.75 * t), -1.08 - t, -0.03, 0.002 + t * 0.84, 0.001 + 0.76 * t], undefined, 0.55 * s);
  }
  lock([0.16, 1.12, 0.26], [0.39, 0.53, 0.98], [0.718, -0.147, 0.56], 0.183, white, 0.42);
  lock([0.16, 1.13, 0.25], [-0.32, 0.53, 1.09], [-0.71, -0.25, 0.59], 0.19, white, -0.38);
  lock([0.02, 1.13, 0.36], [-0.27, 0.53, 1.23], [0.21, -0.21, 0.83], 0.164, white, 0.17);
  lock([0.11, 1.11, 0.35], [0.32, 0.55, 1.04], [-0.096, -0.038, 0.852], 0.095, [0.87, 0.97, 1]);
  lock([-0.02, 1.12, 0.27], [-0.46, 0.58, 1.15], [-0.23, -0.019, 0.88], 0.038, white);
  lock([0.03, 1.14, 0.32], [0.38, 0.53, 1.12], [0.48, 0.03, 0.75], 0.033, white);
  lock([0.025, 1.12, 0.4], [-0.29, 0.33, 1.22], [-0.015, -0.082, 0.789], 0.011, white);
  for (let i = 0; i < 7; i++) {
    const a = i * 2 * PI / 7;
    const x = -0.749, y = 0.407;
    add("trim", i % 2 ? gold : [0.76, 1.23, 1.55], t => {
      const r = 0.005 + 0.046 * sin(t * PI);
      return [x + 0.31 * sin(a) * t, y + 0.31 * cos(a) * t, 0.81 - 0.12 * t * t, r, r];
    });
  }
  bead("gem", [0.14, 2.1, 2.9], -0.749, 0.407, 0.812, 0.073, 0.073, 0.072);
  return parts;
}
