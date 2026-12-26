import type { Draw, Frame } from "../contract/frame.ts";
import type { Geometry } from "../gpu/geometry.ts";
import type { Gpu } from "../gpu/gpu.ts";
import type { Program } from "../gpu/program.ts";
import type { Textures } from "../gpu/textures.ts";
import { WORN } from "../glsl/chunks.ts";
import { UNITS } from "../glsl/units.ts";
import { around, centreOf, radiusOf, type Box } from "../math/box.ts";
import { apply, mirrors, multiply, normalsOf, type Mat4 } from "../math/matrix.ts";
import type { Vec3 } from "../math/vector.ts";

/** One draw of a frame, resolved once for every pass. */
export type Item = {
  readonly draw: Draw;
  readonly geometry: Geometry;
  readonly first: number;
  readonly count: number;
  readonly placed: Placed;
};

/** A mesh's transform to camera space. Draws with the same transform share one object. */
type Placed = {
  readonly eyes: Mat4;
  readonly turn: Float32Array;
  /** -1 if the transform to camera space mirrors the mesh. */
  readonly hand: number;
  readonly front: number;
};

/** A frame ready to be drawn. */
export type Stage = {
  readonly frame: Frame;
  readonly items: readonly Item[];
  /** In pixels of the drawing buffer, and how many of them a CSS pixel is. */
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  /** The sphere around everything drawn, in camera space. */
  readonly centre: Vec3;
  readonly radius: number;
  /** The box around it in Scena's space; null if nothing is drawn. */
  readonly box: Box | null;
};

/** Pose every mesh `frame` draws and resolve its draws. A draw whose mesh does not exist is skipped. */
export function stage(gl: WebGL2RenderingContext, frame: Frame, meshes: ReadonlyMap<string, Geometry>, size: { width: number; height: number; scale: number }): Stage {
  const { view } = frame.camera;
  // Keyed by the mesh's space and the draw's transform, so that equal ones share an object.
  const stood = new Map<Mat4, Map<Mat4 | undefined, { eyes: Mat4; turn: Float32Array; hand: number; ccw: Placed; cw: Placed }>>();
  const boxed = new Map<Geometry, Set<Mat4 | undefined>>();
  const boxes: Box[] = [];
  const place = (geometry: Geometry, at: Mat4 | undefined): Placed => {
    let seen = boxed.get(geometry);
    if (!seen) boxed.set(geometry, (seen = new Set()));
    if (!seen.has(at)) {
      seen.add(at);
      boxes.push(geometry.boxAt(at));
    }
    let places = stood.get(geometry.stands);
    if (!places) stood.set(geometry.stands, (places = new Map()));
    let one = places.get(at);
    if (!one) {
      const eyes = multiply(view, at ? multiply(geometry.stands, at) : geometry.stands);
      const hand = mirrors(eyes) < 0 ? -1 : 1;
      const turn = normalsOf(eyes);
      places.set(at, (one = { eyes, turn, hand, ccw: { eyes, turn, hand, front: hand > 0 ? gl.CCW : gl.CW }, cw: { eyes, turn, hand, front: hand > 0 ? gl.CW : gl.CCW } }));
    }
    return one[geometry.space.winding];
  };
  const items: Item[] = [];
  for (const draw of frame.draws) {
    const geometry = meshes.get(draw.mesh);
    if (!geometry) continue;
    const first = draw.first ?? 0;
    const count = Math.min(draw.count ?? Infinity, geometry.count - first);
    if (!(count > 0)) continue;
    items.push({ draw, geometry, first, count, placed: place(geometry, draw.place) });
  }
  for (const [name, geometry] of meshes) if (boxed.has(geometry)) geometry.stand(frame.poses?.[name], frame.morphs?.[name]);
  const box = around(boxes);
  const [x, y, z] = box ? apply(view, centreOf(box)) : [0, 0, 0];
  return { frame, items, ...size, centre: [x, y, z], radius: box ? radiusOf(box) : 0, box };
}

/**
 * Draw `items` with `program`, setting the transform and coverage of each. `more` sets the rest and returns the extra
 * bits of `scena_worn`.
 */
export function drawEach(gpu: Gpu, textures: Textures, program: Program, items: Iterable<Item>, more?: (item: Item) => number): void {
  gpu.use(program);
  let stood: Placed | null = null;
  for (const item of items) {
    const { placed, geometry, draw: { material } } = item;
    if (placed !== stood) {
      stood = placed;
      program.mat4("scena_eyes", placed.eyes);
      program.mat3("scena_turn", placed.turn);
      program.float("scena_hand", placed.hand);
      gpu.facing(placed.front);
    }
    program.int("scena_bones", geometry.bind());
    const based = textures.bind(UNITS.base, material.base) ? WORN.base : 0;
    const cut = textures.bind(UNITS.cut, material.cut) ? WORN.cut : 0;
    const holed = !based || !material.coverage || material.coverage === "solid" ? 0 : WORN[material.coverage];
    program.float("scena_cutoff", material.cutoff ?? 0.5);
    program.int("scena_worn", based | cut | holed | (more?.(item) ?? 0));
    geometry.draw(item.first, item.count);
  }
}
