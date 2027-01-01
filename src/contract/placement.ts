import { ScenaError } from "./error.ts";
import type { Mesh, Space } from "./mesh.ts";
import { standing } from "./stands.ts";
import { boxOf, moved, type Box } from "../math/box.ts";
import { multiply, type Mat4 } from "../math/matrix.ts";

/** Mesh extents without retaining the source arrays or requiring a GPU. */
export class Placement {
  readonly space: Space;
  readonly stands: Mat4;
  /** Its box in its own space, and in Scena's. */
  readonly own: Box;
  readonly box: Box;

  constructor(protected readonly name: string, mesh: Mesh) {
    this.space = mesh.space;
    this.own = mesh.box ?? boxOf(mesh.positions) ?? { min: [0, 0, 0], max: [0, 0, 0] };
    this.stands = standing(mesh.space);
    const box = moved(this.stands, this.own);
    if (!box) throw new ScenaError(`The mesh ${name} has a box that is not finite.`, { code: "INVALID_MESH" });
    this.box = box;
  }

  /** The matrix from its own space to Scena's, after `place` in its own axes. */
  standsAt(place: Mat4 | undefined): Mat4 {
    return place ? multiply(this.stands, place) : this.stands;
  }

  /** Its box at rest in Scena's space, transformed by `place`. */
  boxAt(place: Mat4 | undefined): Box {
    if (!place) return this.box;
    const box = moved(this.standsAt(place), this.own);
    if (!box) throw new ScenaError(`The mesh ${this.name} is drawn with a place that is not finite.`, { code: "INVALID_MESH" });
    return box;
  }
}
