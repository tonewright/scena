import type { Box } from "../math/box.ts";

/** An axis and its direction. */
export type Axis = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";

/** A mesh's coordinate system: up, facing, handedness and winding. */
export type Space = {
  readonly up: Axis;
  readonly facing: Axis;
  readonly hand: "left" | "right";
  /** The order of a front face's corners, seen from the side its normal points to, in the mesh's own axes. */
  readonly winding: "cw" | "ccw";
};

/** The space of glTF meshes. */
export const GLTF: Space = { up: "+y", facing: "+z", hand: "right", winding: "ccw" };

/** Scena's space, used by the camera and boxes: Z up, facing +Y, right-handed. */
export const SCENA: Space = { up: "+z", facing: "+y", hand: "right", winding: "ccw" };

/** A mesh in its own space. Only positions and indices are required. The arrays are copied, so you can reuse them. */
export type Mesh = {
  readonly space: Space;
  /** Three per vertex. */
  readonly positions: Float32Array;
  /** Three per triangle. */
  readonly indices: Uint32Array | Uint16Array;
  /** Four signed bytes per vertex; the fourth is ignored. A mesh without normals is flat-shaded and gets no outer outline. */
  readonly normals?: Int8Array;
  /** Four signed bytes per vertex: the tangent and its handedness, as in glTF. */
  readonly tangents?: Int8Array;
  /** Two per vertex. */
  readonly uvs?: Float32Array;
  readonly uvs2?: Float32Array;
  /** Four bytes per vertex. White by default. */
  readonly colours?: Uint8Array;
  /** Eight bones per vertex and their weights, which add up to 255. */
  readonly skin?: { readonly joints: Uint16Array; readonly weights: Uint8Array };
  /** The box around the positions. Computed if omitted. */
  readonly box?: Box;
};

/** A shape key: the vertices it moves and how far each moves at weight 1, three numbers each. */
export type Key = {
  readonly name: string;
  readonly vertices: Uint32Array;
  readonly deltas: Float32Array;
  /** Replacement normals and tangents, eight signed bytes per vertex. Applied in full at any weight other than 0. */
  readonly facing?: Int8Array;
};

/** New deltas for a range of a key, starting at entry `from` of its `vertices`. */
export type KeyRun = { readonly from: number; readonly deltas: Float32Array; readonly facing?: Int8Array };
