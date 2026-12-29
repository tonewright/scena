import { moved, type Box } from "../math/box.ts";
import type { Mat4 } from "../math/matrix.ts";
import { cross, scaled, type Vec3 } from "../math/vector.ts";
import { ScenaError } from "./error.ts";
import type { Axis, Space } from "./mesh.ts";

const ALONG: Record<Axis, Vec3> = { "+x": [1, 0, 0], "-x": [-1, 0, 0], "+y": [0, 1, 0], "-y": [0, -1, 0], "+z": [0, 0, 1], "-z": [0, 0, -1] };

const known = new Map<string, Mat4>();

/** The matrix from a mesh's space to Scena's: Z up, facing +Y, right-handed. The same object for equal spaces. */
export function standing(space: Space): Mat4 {
  const alike = `${space.up} ${space.facing} ${space.hand}`;
  let stands = known.get(alike);
  if (!stands) known.set(alike, (stands = turned(space)));
  return stands;
}

function turned(space: Space): Mat4 {
  const [up, facing] = [ALONG[space.up], ALONG[space.facing]];
  if (up.every((n, axis) => Math.abs(n) === Math.abs(facing[axis]))) throw new ScenaError(`A mesh cannot face ${space.facing} with ${space.up} up.`, { code: "INVALID_MESH" });
  const side = scaled(cross(facing, up), space.hand === "left" ? -1 : 1);
  return new Float32Array([side[0], facing[0], up[0], 0, side[1], facing[1], up[1], 0, side[2], facing[2], up[2], 0, 0, 0, 0, 1]);
}

/**
 * A box in a mesh's space converted to Scena's space, so a camera can frame it before the mesh is added. Throws a
 * `ScenaError` if the box is not finite.
 */
export function stood(space: Space, box: Box): Box {
  const stands = moved(standing(space), box);
  if (!stands) throw new ScenaError("A box has a number that is not finite.", { code: "INVALID_MESH" });
  return stands;
}
