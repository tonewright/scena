import { SCENA, type Mat4, type Mesh, type Vec3 } from "../src/index.ts";
import { cross, plus, scaled, unit } from "../src/math/vector.ts";

type Point = { at: Vec3; normal: Vec3; tangent: Vec3 };

/** A mesh over a grid of `across` by `down` cells. `point` gives each vertex from two numbers between 0 and 1. */
export function grid(across: number, down: number, point: (u: number, v: number) => Point): Mesh {
  const count = (across + 1) * (down + 1);
  const positions = new Float32Array(count * 3);
  const normals = new Int8Array(count * 4);
  const tangents = new Int8Array(count * 4);
  const uvs = new Float32Array(count * 2);
  const snorm = (v: Vec3) => v.map((n) => Math.round(n * 127));
  for (let row = 0, i = 0; row <= down; row++) {
    for (let column = 0; column <= across; column++, i++) {
      const { at, normal, tangent } = point(column / across, row / down);
      positions.set(at, i * 3);
      normals.set(snorm(normal), i * 4);
      tangents.set([...snorm(tangent), 127], i * 4);
      uvs.set([column / across, row / down], i * 2);
    }
  }
  const indices = new Uint32Array(across * down * 6);
  for (let row = 0, i = 0; row < down; row++) {
    for (let column = 0; column < across; column++, i += 6) {
      const a = row * (across + 1) + column;
      indices.set([a, a + 1, a + across + 2, a, a + across + 2, a + across + 1], i);
    }
  }
  return { space: SCENA, positions, normals, tangents, uvs, indices };
}

export function sphere(radius: number, centre: Vec3 = [0, 0, 0], fine = 64): Mesh {
  return grid(fine * 2, fine, (u, v) => {
    const [round, up] = [u * Math.PI * 2, (v - 0.5) * Math.PI];
    const normal: Vec3 = [Math.cos(up) * Math.cos(round), Math.cos(up) * Math.sin(round), Math.sin(up)];
    return { at: plus(centre, scaled(normal, radius)), normal, tangent: [-Math.sin(round), Math.cos(round), 0] };
  });
}

/** A square lying flat, or upright and facing +Y. */
export function square(side: number, centre: Vec3, standing = false): Mesh {
  return grid(1, 1, (u, v) => {
    const [x, y] = [(u - 0.5) * side, (v - 0.5) * side];
    return standing
      ? { at: [centre[0] - x, centre[1], centre[2] + y], normal: [0, 1, 0], tangent: [-1, 0, 0] }
      : { at: [centre[0] + x, centre[1] + y, centre[2]], normal: [0, 0, 1], tangent: [1, 0, 0] };
  });
}

/** A tube wound `turns` times around a ring and `twists` times through it. */
export function knot(turns: number, twists: number, thick: number, fine = 1): Mesh {
  const path = (t: number): Vec3 => {
    const a = t * Math.PI * 2;
    const r = 1 + 0.45 * Math.cos(twists * a);
    return [r * Math.cos(turns * a), 0.45 * Math.sin(twists * a), r * Math.sin(turns * a)];
  };
  return grid(Math.round(480 * fine), Math.round(40 * fine), (u, v) => {
    const [at, next] = [path(u), path(u + 1e-3)];
    const along = unit(plus(next, scaled(at, -1)));
    const side = unit(cross(along, plus(at, next)));
    const up = cross(side, along);
    const a = v * Math.PI * 2;
    const normal = plus(scaled(side, Math.cos(a)), scaled(up, Math.sin(a)));
    return { at: plus(at, scaled(normal, thick)), normal, tangent: along };
  });
}

/** A transform for `place`: turned about the up axis, then moved to `at`. */
export function placed([x, y, z]: Vec3, turn = 0): Mat4 {
  return new Float32Array([Math.cos(turn), Math.sin(turn), 0, 0, -Math.sin(turn), Math.cos(turn), 0, 0, 0, 0, 1, 0, x, y, z, 1]);
}

/** A texture made texel by texel, RGBA from 0 to 255. */
export function texels(width: number, height: number, texel: (x: number, y: number) => readonly [number, number, number, number]): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) data.set(texel(x, y), i);
  return data;
}
