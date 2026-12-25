import type { Mat4 } from "../math/matrix.ts";
import type { Vec3, Vec4 } from "../math/vector.ts";
import type { Material, Values } from "./shading.ts";
import type { Channel } from "./texture.ts";

/**
 * One picture, whole: what is drawn, from where, in what light. Nothing a frame holds is written again once the viewer
 * has it, as what changed is told by which object it is.
 */
export type Frame = {
  /** Drawn in this order. */
  readonly draws: readonly Draw[];
  readonly camera: Camera;
  readonly light: Light;
  /** What a look or a layer takes for the whole frame, by its own name, made by its `lit`. */
  readonly scene?: Readonly<Record<string, Values>>;
  /**
   * By mesh: twelve numbers a bone, a 3x4 matrix row by row that takes a vertex from rest to the pose, the inverse of
   * its bind in it. Another array for each pose. A mesh with none stands at rest.
   */
  readonly poses?: Readonly<Record<string, Float32Array>>;
  /** By mesh: a weight a shape key. */
  readonly morphs?: Readonly<Record<string, ReadonlyMap<string, number>>>;
  /** A line round every draw; none where left out. */
  readonly outline?: Outline;
  /** How the picture is finished: with its tone curve alone where left out. */
  readonly finish?: Finish;
  /** In place of the shading: the base colour as it is, or each draw's `shown` texture. */
  readonly show?: "unlit" | { readonly channel: Channel | null };
  /** Laid over the meshes. */
  readonly over?: readonly Overlay[];
};

/** A run of a mesh's triangles, and what it wears. */
export type Draw = {
  /** The name its mesh is held by. */
  readonly mesh: string;
  /** Where in the mesh's indices it starts, and how many it takes: all of them where left out. */
  readonly first?: number;
  readonly count?: number;
  readonly material: Material;
  /** What a pick answers, a whole number under 16,777,215; one with none is never picked. */
  readonly id?: number;
  /** Where the mesh stands, in its own axes. */
  readonly place?: Mat4;
  /** A highlight: linear light, and its share of the colour before light meets it. */
  readonly tint?: { readonly colour: Vec3; readonly share: number };
  /** The texture `Frame.show` draws here as it is stored; grey without one. */
  readonly shown?: string;
  /** Whether it casts a shadow; it does where left out. */
  readonly shadow?: boolean;
  /** Its own line, or none. */
  readonly outline?: Partial<Omit<Outline, "inside">> | false;
};

/** Where the picture is seen from, in Scena's space: Z up, facing +Y. `orbit` makes one. */
export type Camera = { readonly view: Mat4; readonly projection: Mat4 };

/** A light from far away: the way to it in the eye's space (right, up, toward the eye), so it turns with the camera. */
export type Beam = { readonly to: Vec3; readonly colour: Vec3 };

/** What every shading is lit by. The key casts the shadow; sky and ground light what faces up and down. */
export type Light = { readonly key: Beam; readonly fill: Beam; readonly back: Beam; readonly sky: Vec3; readonly ground: Vec3 };

/** A line round a shape. */
export type Outline = {
  readonly colour: Vec3;
  /** In CSS pixels. */
  readonly width: number;
  /** A channel of the vertices' colour the width is times. */
  readonly taper?: Channel;
  /** Whether folds and creases inside the shape are drawn too; they are where left out. */
  readonly inside?: boolean;
};

/** What the whole picture goes through last. */
export type Finish = {
  /** Light past `threshold` bleeding out by `strength`, and `halo` times as much beyond the shape as over it. */
  readonly bloom?: { readonly threshold: number; readonly strength: number; readonly halo?: number };
  /** How strongly the floor mirrors what stands on it. */
  readonly floor?: number;
  /** Whether bright light is eased into what a screen can show; it is where left out. */
  readonly tone?: boolean;
};

/** Lines and dots seen through a mesh, or a value a vertex laid on it. */
export type Overlay = Lines | Heat;

/** In the mesh's own numbers and drawn as CSS colours, over the finished picture. */
export type Lines = {
  readonly kind: "lines";
  readonly mesh: string;
  /** Where they stand, as a draw's. */
  readonly place?: Mat4;
  /** Six numbers a line: its two ends. */
  readonly ends: Float32Array;
  /** Four bytes a line. */
  readonly colours: Uint8Array;
  /** In CSS pixels. */
  readonly widths: Float32Array;
  /** One a line that is dashed, 0 one that is not; none are where left out. */
  readonly dashed?: Uint8Array;
  /** Three numbers a dot, four bytes of colour, how far across, and one where it is a ring. */
  readonly dots?: { readonly at: Float32Array; readonly colours: Uint8Array; readonly sizes: Float32Array; readonly hollow?: Uint8Array };
};

/** Drawn where a vertex's value passes `from.at`, from one colour to the other: linear light, then how much of it. */
export type Heat = {
  readonly kind: "heat";
  readonly mesh: string;
  readonly values: Float32Array;
  readonly from: { readonly at: number; readonly colour: Vec4 };
  readonly to: { readonly at: number; readonly colour: Vec4 };
};
