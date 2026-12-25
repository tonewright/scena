import type { Vec3 } from "./vector.ts";

/** Sixteen numbers, column by column, as a shader takes them. */
export type Mat4 = Float32Array;

export const IDENTITY: Mat4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/** `m` applied to the point `p`, before any division. */
export function apply(m: Mat4, p: Vec3): [number, number, number, number] {
  const row = (r: number) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r];
  return [row(0), row(1), row(2), row(3)];
}

/** `a` times `b`. */
export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 16; c += 4) {
    const [x, y, z, w] = [b[c], b[c + 1], b[c + 2], b[c + 3]];
    for (let r = 0; r < 4; r++) out[c + r] = a[r] * x + a[4 + r] * y + a[8 + r] * z + a[12 + r] * w;
  }
  return out;
}

/** The determinant of the turn and scale in `m`: negative where it mirrors. */
export function mirrors(m: Mat4): number {
  return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
}

/** The matrix that carries `m`'s normals: its inverse, transposed, as nine numbers; `m`'s own turn where it is flat. */
export function normalsOf(m: Mat4): Float32Array {
  const by = mirrors(m);
  const k = Math.abs(by) > 1e-30 ? 1 / by : 0;
  if (k === 0) return new Float32Array([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]);
  return new Float32Array([
    (m[5] * m[10] - m[6] * m[9]) * k, (m[6] * m[8] - m[4] * m[10]) * k, (m[4] * m[9] - m[5] * m[8]) * k,
    (m[2] * m[9] - m[1] * m[10]) * k, (m[0] * m[10] - m[2] * m[8]) * k, (m[1] * m[8] - m[0] * m[9]) * k,
    (m[1] * m[6] - m[2] * m[5]) * k, (m[2] * m[4] - m[0] * m[6]) * k, (m[0] * m[5] - m[1] * m[4]) * k,
  ]);
}

/** The inverse of `m`; null where it has none. */
export function invert(m: Mat4): Mat4 | null {
  const a = Array.from(m, Number);
  const s = [a[0] * a[5] - a[1] * a[4], a[0] * a[6] - a[2] * a[4], a[0] * a[7] - a[3] * a[4], a[1] * a[6] - a[2] * a[5], a[1] * a[7] - a[3] * a[5], a[2] * a[7] - a[3] * a[6]];
  const c = [a[8] * a[13] - a[9] * a[12], a[8] * a[14] - a[10] * a[12], a[8] * a[15] - a[11] * a[12], a[9] * a[14] - a[10] * a[13], a[9] * a[15] - a[11] * a[13], a[10] * a[15] - a[11] * a[14]];
  const det = s[0] * c[5] - s[1] * c[4] + s[2] * c[3] + s[3] * c[2] - s[4] * c[1] + s[5] * c[0];
  if (!Number.isFinite(det) || Math.abs(det) < 1e-20) return null;
  const k = 1 / det;
  return new Float32Array([
    (a[5] * c[5] - a[6] * c[4] + a[7] * c[3]) * k, (-a[1] * c[5] + a[2] * c[4] - a[3] * c[3]) * k,
    (a[13] * s[5] - a[14] * s[4] + a[15] * s[3]) * k, (-a[9] * s[5] + a[10] * s[4] - a[11] * s[3]) * k,
    (-a[4] * c[5] + a[6] * c[2] - a[7] * c[1]) * k, (a[0] * c[5] - a[2] * c[2] + a[3] * c[1]) * k,
    (-a[12] * s[5] + a[14] * s[2] - a[15] * s[1]) * k, (a[8] * s[5] - a[10] * s[2] + a[11] * s[1]) * k,
    (a[4] * c[4] - a[5] * c[2] + a[7] * c[0]) * k, (-a[0] * c[4] + a[1] * c[2] - a[3] * c[0]) * k,
    (a[12] * s[4] - a[13] * s[2] + a[15] * s[0]) * k, (-a[8] * s[4] + a[9] * s[2] - a[11] * s[0]) * k,
    (-a[4] * c[3] + a[5] * c[1] - a[6] * c[0]) * k, (a[0] * c[3] - a[1] * c[1] + a[2] * c[0]) * k,
    (-a[12] * s[3] + a[13] * s[1] - a[14] * s[0]) * k, (a[8] * s[3] - a[9] * s[1] + a[10] * s[0]) * k,
  ]);
}
