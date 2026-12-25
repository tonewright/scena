import type { Box } from "../math/box.ts";

/** One way along an axis. */
export type Axis = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";

/** What a mesh's numbers mean: which way is up, which way it faces, its hand, and how a front face winds. */
export type Space = {
  readonly up: Axis;
  readonly facing: Axis;
  readonly hand: "left" | "right";
  /** Which way a front face's corners go, seen from the side its normal points to, in the mesh's own axes. */
  readonly winding: "cw" | "ccw";
};

/** How a glTF file keeps its meshes. */
export const GLTF: Space = { up: "+y", facing: "+z", hand: "right", winding: "ccw" };

/** The space the camera and every box are in: Z up, facing +Y, right-handed. */
export const SCENA: Space = { up: "+z", facing: "+y", hand: "right", winding: "ccw" };

/**
 * A mesh in its own numbers. Only positions and indices are needed; the rest is empty or left out where there is none.
 * Its arrays are the caller's again once it is handed over.
 */
export type Mesh = {
  readonly space: Space;
  /** Three a vertex. */
  readonly positions: Float32Array;
  /** Three a triangle. */
  readonly indices: Uint32Array | Uint16Array;
  /** Four signed bytes a vertex, the fourth unread. Left out, every triangle is flat. */
  readonly normals?: Int8Array;
  /** Four signed bytes a vertex: the tangent, then its hand, as glTF keeps it. */
  readonly tangents?: Int8Array;
  /** Two a vertex. */
  readonly uvs?: Float32Array;
  readonly uvs2?: Float32Array;
  /** Four bytes a vertex, white where left out. */
  readonly colours?: Uint8Array;
  /** Eight bones a vertex, and how much each moves it, the eight adding up to 255. */
  readonly skin?: { readonly joints: Uint16Array; readonly weights: Uint8Array };
  /** The box around the positions, worked out where left out. */
  readonly box?: Box;
};

/** A shape key: the vertices it moves, and three numbers each for how far at full weight. */
export type Key = {
  readonly name: string;
  readonly vertices: Uint32Array;
  readonly deltas: Float32Array;
  /** Where it turns them too: each one's normal and then its tangent, four signed bytes each, worn at any weight. */
  readonly facing?: Int8Array;
};

/** A run of a key's moves written again, `from` an entry of its `vertices`. */
export type KeyRun = { readonly from: number; readonly deltas: Float32Array; readonly facing?: Int8Array };
