import type { Mat4 } from "../math/matrix.ts";
import type { Vec3, Vec4 } from "../math/vector.ts";
import type { Material, Values } from "./shading.ts";
import type { Channel } from "./texture.ts";

/** One complete picture: what to draw, the camera and the light. Do not change it after passing it to the viewer. */
export type Frame = {
  /** Drawn in this order. */
  readonly draws: readonly Draw[];
  readonly camera: Camera;
  readonly light: Light;
  /** Frame-wide values for shadings and layers, by name, made with `lit`. */
  readonly scene?: Readonly<Record<string, Values>>;
  /**
   * By mesh: 12 numbers per bone, a 3x4 matrix row by row from the rest position to the pose, with the inverse bind
   * matrix already applied. Pass a new array for each pose. A mesh without one is drawn at rest.
   */
  readonly poses?: Readonly<Record<string, Float32Array>>;
  /** By mesh: shape key weights by key name. */
  readonly morphs?: Readonly<Record<string, ReadonlyMap<string, number>>>;
  /** A line around every draw. None by default. */
  readonly outline?: Outline;
  /** Final colour, bloom and floor. Only the tone curve by default. Ignored in debug views. */
  readonly finish?: Finish;
  /**
   * A debug view instead of the shading: the unlit colour, or each draw's `shown` texture. `channel: null` shows all
   * channels.
   */
  readonly show?: "unlit" | { readonly channel: Channel | null };
  /** Drawn over the meshes. */
  readonly over?: readonly Overlay[];
};

/** A range of a mesh's triangles and its material. */
export type Draw = {
  /** The mesh's name. */
  readonly mesh: string;
  /** The first index and the number of indices. The whole mesh by default. */
  readonly first?: number;
  readonly count?: number;
  readonly material: Material;
  /** What `pick` returns: a whole number under 16,777,215. A draw without one cannot be picked. */
  readonly id?: number;
  /** A transform, in the mesh's own axes. */
  readonly place?: Mat4;
  /** A highlight: a linear colour and how much of it is mixed into the surface colour before lighting. */
  readonly tint?: { readonly colour: Vec3; readonly share: number };
  /** The texture `Frame.show` displays for this draw; grey if not set. */
  readonly shown?: string;
  /** Whether it casts a shadow. True by default. */
  readonly shadow?: boolean;
  /** Changes to the frame's outline for this draw, or false for none. Ignored if the frame has no outline. */
  readonly outline?: Partial<Omit<Outline, "inside">> | false;
};

/**
 * The view and projection matrices, column-major, from Scena's space (Z up, facing +Y, right-handed) to WebGL's clip
 * space. The projection must be perspective: occlusion and inner lines are wrong with an orthographic one.
 * `orbit.camera` makes one.
 */
export type Camera = { readonly view: Mat4; readonly projection: Mat4 };

/** A distant light: the direction to it in camera space (right, up, toward the camera), and its colour. */
export type Beam = { readonly to: Vec3; readonly colour: Vec3 };

/** The lights. The key light casts the shadow. Sky and ground light surfaces facing up and down. */
export type Light = { readonly key: Beam; readonly fill: Beam; readonly back: Beam; readonly sky: Vec3; readonly ground: Vec3 };

/** A line around a shape. */
export type Outline = {
  readonly colour: Vec3;
  /** In CSS pixels. */
  readonly width: number;
  /** A vertex colour channel that scales the width. */
  readonly taper?: Channel;
  /** Follow the perspective projection of the normal and ease out where its direction vanishes. */
  readonly perspective?: boolean;
  /** Draw inner folds and creases. True by default. Use "soft" for a filtered, lighter stroke. */
  readonly inside?: boolean | "soft";
};

/** Effects applied to the whole picture. */
export type Finish = {
  /** Soften interior steps and reduce coverage patterns at fractional render scales in CSS pixels. Off by default. */
  readonly smoothEdges?: boolean;
  /** Exposure in stops before bloom and tone mapping. Defaults to zero. Values outside [-16, 16] throw a ScenaError. */
  readonly exposure?: number;
  /** Linear RGB multipliers before bloom. Defaults to white. Each must be finite and in [0, 8] or drawing throws. */
  readonly balance?: Vec3;
  /** Spread bright light across the image. All fields must be finite and nonnegative. Threshold and knee use exposed linear luminance. */
  readonly bloom?: {
    readonly threshold: number;
    readonly strength: number;
    /** Multiply bloom outside the silhouette. Defaults to one. */
    readonly halo?: number;
    /** Half-width of a soft, filtered transition. Defaults to zero. Must be finite and between zero and threshold. */
    readonly knee?: number;
  };
  /** Finite nonnegative strength of the floor's reflection. */
  readonly floor?: number;
  /** Use the standard curve (default), false to clamp, or "filmic" for softer shadows and a gradual highlight roll-off. */
  readonly tone?: boolean | "filmic";
};

/** Lines and dots drawn over a mesh, or a heat map on it. */
export type Overlay = Lines | Heat;

/**
 * Lines and dots drawn over the finished picture, never hidden by the model. Positions are in the mesh's own space and
 * do not follow its pose. Colours are sRGB.
 */
export type Lines = {
  readonly kind: "lines";
  readonly mesh: string;
  /** A transform, as `Draw.place`. */
  readonly place?: Mat4;
  /** Six numbers per line: its two ends. */
  readonly ends: Float32Array;
  /** Four bytes per line. */
  readonly colours: Uint8Array;
  /** In CSS pixels. */
  readonly widths: Float32Array;
  /** One per line: 1 for dashed, 0 for solid. Solid by default. */
  readonly dashed?: Uint8Array;
  /** Per dot: three numbers of position, four bytes of colour, a diameter, and 1 for a ring. */
  readonly dots?: { readonly at: Float32Array; readonly colours: Uint8Array; readonly sizes: Float32Array; readonly hollow?: Uint8Array };
};

/**
 * A heat map. Vertices with a value above `from.at` are coloured from one end's colour to the other's. Colours are
 * linear, with opacity last.
 */
export type Heat = {
  readonly kind: "heat";
  readonly mesh: string;
  readonly values: Float32Array;
  readonly from: { readonly at: number; readonly colour: Vec4 };
  readonly to: { readonly at: number; readonly colour: Vec4 };
};
