import type { Vec3 } from "../math/vector.ts";
import { ScenaError } from "./error.ts";

/** What one value a shading reads is, by its GLSL name. */
export type Single = "float" | "int" | "vec2" | "vec3" | "vec4" | "ivec2" | "ivec3" | "ivec4" | "mat4";

/** One value, or a row of them: `vec4[48]`. */
export type Kind = Single | `${Single}[${number}]`;

/** The values a shading declares, by name. */
export type Kinds = Readonly<Record<string, Kind>>;

type Given<K extends Kind> = K extends "float" | "int" ? number : ArrayLike<number>;

/** Values as a caller gives them: a number for a `float` or an `int`, a list for the rest. */
export type Values = Readonly<Record<string, number | ArrayLike<number>>>;

/** Whether a base colour's alpha is ignored, says where the part has holes, or says how much of it is there. */
export type Coverage = "solid" | "cutout" | "blend";

/** What one draw wears. Never written again once a frame holds it: one that changes is another object. */
export type Material = {
  /** The shading's name. */
  readonly shading: string;
  /** The base colour's texture. */
  readonly base?: string;
  /** Linear light, times the base colour; white where left out. */
  readonly colour?: Vec3;
  /** `solid` where left out. */
  readonly coverage?: Coverage;
  /** The alpha a `cutout` begins at, 0.5 where left out. */
  readonly cutoff?: number;
  /** A texture whose red says where the part is, usually held with `keep`. */
  readonly cut?: string;
  /** How much of it is there, 1 where left out. */
  readonly opacity?: number;
  /** The shading's textures, each the name one is held by. */
  readonly textures?: Readonly<Record<string, string | undefined>>;
  readonly values?: Values;
};

/** What `shading` is told: the names it reads, and its GLSL. */
export type Recipe<T extends string, V extends Kinds, S extends Kinds> = {
  /** What a material calls it. */
  readonly name: string;
  /** Textures it reads, each a `sampler2D` of its name, with `has_<name>` beside it. */
  readonly textures?: readonly T[];
  /** What a material sets, read as `material.<name>`; one not set is zero. */
  readonly values?: V;
  /** What a frame sets for every draw, read as `scene.<name>`. */
  readonly scene?: S;
  /** `void surface(inout Surface s)`: what is there. */
  readonly surface?: string;
  /** `vec3 shade(Surface s, Light l)`: how light meets it, in linear light. */
  readonly shade: string;
  /** The shading worn while this one compiles; without one, the frame waits. */
  readonly until?: string;
};

/** A look: what it reads, how it shades, and `material` to wear it by. */
export type Shading<T extends string = string, V extends Kinds = Kinds, S extends Kinds = Kinds> = Required<Pick<Recipe<T, V, S>, "name" | "shade">> & {
  readonly textures: readonly T[];
  readonly values: V;
  readonly scene: S;
  readonly surface: string | null;
  readonly until: string | null;
  /** A material that wears it, its textures and values checked as it is typed. */
  material(worn?: Worn<T, V>): Material;
  /** Its values for a whole frame, for `Frame.scene`. */
  lit(values: { readonly [K in keyof S]?: Given<S[K]> }): Values;
};

/** A material without its shading's name, held to what that shading declares. */
export type Worn<T extends string, V extends Kinds> = Omit<Material, "shading" | "textures" | "values"> & {
  readonly textures?: { readonly [K in T]?: string };
  readonly values?: { readonly [K in keyof V]?: Given<V[K]> };
};

/** The most textures a shading may read: WebGL2 promises sixteen, and the viewer binds five of its own. */
export const MOST_TEXTURES = 11;

const NAME = /^[a-z][a-z0-9_]*$/;
const TAKEN = new Set(["material", "scene", "surface", "shade", "reaches", "closed", "mapped", "to_eye", "to_eye_direction", "srgb_to_linear", "linear_to_srgb"]);
const KIND = /^(float|int|i?vec[234]|mat4)(\[[1-9]\d*\])?$/;

/** Make a shading. Refused at once, by name, where a name or a kind cannot be read or there are too many textures. */
export function shading<const T extends string = never, const V extends Kinds = Record<never, Kind>, const S extends Kinds = Record<never, Kind>>(recipe: Recipe<T, V, S>): Shading<T, V, S> {
  const { name, textures = [], values = {} as V, scene = {} as S, surface = null, shade, until = null } = recipe;
  const refuse = (why: string): never => {
    throw new ScenaError(`The shading ${name} ${why}.`);
  };
  if (textures.length > MOST_TEXTURES) refuse(`reads ${textures.length} textures, and ${MOST_TEXTURES} is the most`);
  if (new Set(textures).size < textures.length) refuse("names a texture twice");
  for (const one of textures) if (TAKEN.has(one)) refuse(`names a texture ${one}, which is a word of Scena's`);
  for (const one of [...textures, ...Object.keys(values), ...Object.keys(scene)]) {
    if (!NAME.test(one) || one.startsWith("scena_") || one.startsWith("has_")) refuse(`names something ${one}: a name is lowercase letters, digits and _, and begins with neither scena_ nor has_`);
  }
  for (const [one, kind] of [...Object.entries(values), ...Object.entries(scene)]) if (!KIND.test(kind)) refuse(`says ${one} is a ${kind}, which is no kind of value`);
  if (!/\bvec3\s+shade\s*\(/.test(shade)) refuse("has no `vec3 shade(Surface s, Light l)`");
  if (surface !== null && !/\bvoid\s+surface\s*\(/.test(surface)) refuse("has a surface with no `void surface(inout Surface s)`");
  return {
    name, textures, values, scene, surface, shade, until,
    material: (worn = {}) => ({ ...worn, shading: name }) as Material,
    lit: (given) => given as Values,
  };
}
