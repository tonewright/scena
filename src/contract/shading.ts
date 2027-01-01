import type { Vec3 } from "../math/vector.ts";
import { ScenaError } from "./error.ts";

/** The GLSL type of one value. */
export type Single = "float" | "int" | "vec2" | "vec3" | "vec4" | "ivec2" | "ivec3" | "ivec4" | "mat4";

/** A GLSL type, or an array of one: `vec4[48]`. */
export type Kind = Single | `${Single}[${number}]`;

/** The values a shading declares, by name. */
export type Kinds = Readonly<Record<string, Kind>>;

type Given<K extends Kind> = K extends "float" | "int" ? number : ArrayLike<number>;

/** Values as a caller passes them: a number for `float` and `int`, an array for the rest. */
export type Values = Readonly<Record<string, number | ArrayLike<number>>>;

/** How the base colour's alpha is used: ignored, as a cutout, or as opacity. */
export type Coverage = "solid" | "cutout" | "blend";

/** What a draw is drawn with. Do not change one a frame has used; make a new object. */
export type Material = {
  /** The shading's name. */
  readonly shading: string;
  /** The base colour's texture. */
  readonly base?: string;
  /** Multiplied with the base colour, in linear light. White by default. */
  readonly colour?: Vec3;
  /** `solid` by default. */
  readonly coverage?: Coverage;
  /** Composite the nearest surface of this draw over earlier draws in linear light.
   * Composited draws follow opaque draws, without casting shadows or drawing outlines. */
  readonly composite?: "over";
  /** The alpha at a cutout's edge, 0.5 by default. */
  readonly cutoff?: number;
  /** A mask texture: its red channel is 1 where the part exists. Usually added with `keep`. */
  readonly cut?: string;
  /** A foreground surface or a detail to detect behind it. Ordinary surfaces block hidden details. */
  readonly screen?: "foreground" | "detail";
  /** Opacity, 1 by default. */
  readonly opacity?: number;
  /** The names of the textures for the shading's samplers. */
  readonly textures?: Readonly<Record<string, string | undefined>>;
  readonly values?: Values;
};

/** The name of every texture a material sets, and undefined for some it does not. */
export function texturesOf({ base, cut, textures = {} }: Material): readonly (string | undefined)[] {
  return [base, cut, ...Object.values(textures)];
}

/** Values `surface` passes to later functions and to layers, by name. No arrays. */
export type Facts = Readonly<Record<string, Single>>;

/** What a shading and a layer both declare: the names they read, and their GLSL. */
type Written<T extends string, V extends Kinds, S extends Kinds> = {
  /** The name materials use. */
  readonly name: string;
  /** Texture names. Each becomes a `sampler2D`, with `has_<name>` beside it. */
  readonly textures?: readonly T[];
  /** Set by a material, read as `material.<name>`; zero if not set. */
  readonly values?: V;
  /** Set once per frame, read as `scene.<name>`. */
  readonly scene?: S;
  /** Set by `surface`, read by later functions and layers as `facts.<name>`; zero until set. */
  readonly facts?: Facts;
  /** `void surface(inout Surface s, Light l)`: changes the surface before lighting. */
  readonly surface?: string;
};

/** What `shading` takes. */
export type Recipe<T extends string, V extends Kinds, S extends Kinds> = Written<T, V, S> & {
  /** `vec3 shade(Surface s, Light l)`: returns the lit colour, in linear light. */
  readonly shade: string;
  /** `vec3 outline(Surface s, vec3 line)`: returns the outline's colour. `line` is the colour the frame or draw sets. */
  readonly outline?: string;
  /** A shading to use while this one compiles. If the viewer does not have it, the frame waits. */
  readonly until?: string;
};

/** What `layer` takes: `surface`, `shade` or both. */
export type LayerRecipe<T extends string, V extends Kinds, S extends Kinds> = Written<T, V, S> & {
  /** `vec3 shade(Surface s, Light l, vec3 under)`: returns the colour, given the colour under this layer. */
  readonly shade?: string;
};

/** An effect that goes over any shading. */
export type Layer<N extends string = string, T extends string = string, V extends Kinds = Kinds, S extends Kinds = Kinds> = Omit<Base<T, V, S>, "name"> & {
  readonly name: N;
  readonly shade: string | null;
  /** Values for `Frame.scene`, under this layer's name. */
  lit(values: Setting<S>): Values;
};

type Base<T extends string, V extends Kinds, S extends Kinds> = {
  readonly name: string;
  readonly textures: readonly T[];
  readonly values: V;
  readonly scene: S;
  readonly facts: Facts;
  readonly surface: string | null;
};

/** A shading, and `material` to make materials for it. */
export type Shading<T extends string = string, V extends Kinds = Kinds, S extends Kinds = Kinds, L extends Layer = Layer> = Base<T, V, S> & {
  readonly shade: string;
  readonly outline: string | null;
  readonly until: string | null;
  /** The base shading's name, without its layers. */
  readonly look: string;
  /** Its layers, lowest first. */
  readonly layers: readonly L[];
  /** Make a material. Textures and values are type-checked. A layer's go under the layer's name. */
  material(worn?: Worn<T, V>, layers?: Over<L>): Material;
  /** Values for `Frame.scene`, under the name in `look`. */
  lit(values: Setting<S>): Values;
};

type Dressed = Pick<Material, "textures" | "values">;
type Over<L extends Layer> = [L] extends [never] ? Readonly<Record<string, never>> : { readonly [One in L as One["name"]]?: Pick<Worn<One["textures"][number], One["values"]>, "textures" | "values"> };
type Setting<K extends Kinds> = { readonly [Name in keyof K]?: Given<K[Name]> };

/** A material's fields, limited to what its shading declares. */
export type Worn<T extends string, V extends Kinds> = Omit<Material, "shading" | "textures" | "values"> & {
  readonly textures?: { readonly [K in T]?: string };
  readonly values?: Setting<V>;
};

/** The most textures a shading and its layers may read. WebGL2 guarantees 16, and the viewer uses 5. */
export const MOST_TEXTURES = 11;

const NAME = /^[a-z][a-z0-9_]*$/;
/**
 * Without `_`, so that two layers' renamed identifiers cannot clash; the excluded words are prefixes GLSL or Scena
 * reserves.
 */
const LAYER = /^(?!(?:gl|webgl|has|scena)$)[a-z][a-z0-9]*$/;
function checkTextureNames(textures: readonly string[], refuse: (message: string) => never): void {
  for (const one of textures) if (TAKEN.has(one)) refuse(`names a texture ${one}, which is a reserved name`);
}

const TAKEN = new Set(["material", "scene", "facts", "surface", "shade", "outline", "reaches", "closed", "silhouette", "contact_shadow", "foreground_at", "detail_behind", "mapped", "to_eye", "to_eye_direction", "srgb_to_linear", "linear_to_srgb"]);
const KIND = /^(float|int|i?vec[234]|mat4)(\[[1-9]\d*\])?$/;

/** Make a shading. Throws a `ScenaError` for an invalid name or type, or too many textures. */
export function shading<const T extends string = never, const V extends Kinds = Record<never, Kind>, const S extends Kinds = Record<never, Kind>>(recipe: Recipe<T, V, S>): Shading<T, V, S, never> {
  const { shade, outline = null, until = null } = recipe;
  const { base, refuse } = checked("shading", recipe);
  if (!/\bvec3\s+shade\s*\(/.test(shade)) refuse("has no `vec3 shade(Surface s, Light l)`");
  if (outline !== null && !/\bvec3\s+outline\s*\(/.test(outline)) refuse("has an outline with no `vec3 outline(Surface s, vec3 line)`");
  return worn({ ...base, shade, outline, until, look: recipe.name, layers: [] });
}

/** Make a layer for `layered`. Throws as `shading` does. */
export function layer<const N extends string, const T extends string = never, const V extends Kinds = Record<never, Kind>, const S extends Kinds = Record<never, Kind>>(recipe: LayerRecipe<T, V, S> & { readonly name: N }): Layer<N, T, V, S> {
  const { name, shade = null } = recipe;
  const { base, refuse } = checked("layer", recipe);
  if (!LAYER.test(name)) refuse("is not a valid layer name: use lowercase letters and digits, and not gl, webgl, has or scena");
  if (shade === null && base.surface === null) refuse("has neither a surface nor a shade");
  if (shade !== null && !/\bvec3\s+shade\s*\(/.test(shade)) refuse("has no `vec3 shade(Surface s, Light l, vec3 under)`");
  return { ...base, name, shade, lit };
}

/**
 * A new shading: `look` with `layers` over it, lowest first, named `look+layer`. While it compiles, `look` is used if
 * the viewer has it. Each layer's names are separate; only facts are shared.
 */
export function layered<T extends string, V extends Kinds, S extends Kinds, K extends Layer, const L extends readonly Layer[]>(look: Shading<T, V, S, K>, ...layers: L): Shading<T, V, S, K | L[number]>;
export function layered<const L extends readonly Layer[]>(look: Shading, ...layers: L): Shading<string, Kinds, Kinds, Layer | L[number]>;
export function layered(look: Shading, ...over: readonly Layer[]): Shading {
  const layers = [...look.layers, ...over];
  const names = [look.look, ...layers.map((one) => one.name)];
  const refuse = refusing("shading", names.join("+"));
  if (new Set(names).size < names.length) refuse("uses one name twice");
  const textures = [...look.textures, ...over.flatMap((one) => one.textures.map((texture) => within(one, texture)))];
  if (textures.length > MOST_TEXTURES) refuse(tooMany(textures));
  checkTextureNames(textures, refuse);
  for (const part of ["textures", "values", "scene"] as const) {
    const own = new Set(part === "textures" ? look.textures : Object.keys(look[part]));
    for (const one of over) {
      const twice = (part === "textures" ? one.textures : Object.keys(one[part])).find((each) => own.has(within(one, each)));
      if (twice !== undefined) refuse(`already names something ${within(one, twice)}, which is what ${twice} of its layer ${one.name} becomes`);
    }
  }
  const facts: Record<string, Single> = { ...look.facts };
  for (const one of over) {
    for (const [fact, kind] of Object.entries(one.facts)) {
      if ((facts[fact] ?? kind) !== kind) refuse(`declares the fact ${fact} as ${facts[fact]}, and its layer ${one.name} as ${kind}`);
      facts[fact] = kind;
    }
  }
  return worn({ ...look, name: names.join("+"), textures, facts, until: look.name, layers });
}

/** What a layer's own name becomes in the combined shader. */
export function within({ name }: Pick<Layer, "name">, own: string): string {
  return `${name}_${own}`;
}

function worn<T extends string, V extends Kinds, S extends Kinds, L extends Layer>(of: Omit<Shading<T, V, S, L>, "material" | "lit">): Shading<T, V, S, L> {
  const { name, layers } = of;
  return {
    ...of,
    material: ({ textures, values, ...own } = {}, over = {}) => {
      const each = Object.entries(over as Readonly<Record<string, Dressed | undefined>>);
      const stranger = each.find(([one]) => !layers.some((layer) => layer.name === one));
      if (stranger) refusing("shading", name)(`has no layer ${stranger[0]}`);
      const flat = <K>(mine: Readonly<Record<string, K>> | undefined, part: "textures" | "values") =>
        Object.fromEntries([...Object.entries(mine ?? {}), ...each.flatMap(([one, dressed]) => Object.entries(dressed?.[part] ?? {}).map(([key, value]) => [within({ name: one }, key), value as K] as const))]);
      return { ...own, shading: name, ...((textures || each.length > 0) && { textures: flat(textures, "textures") }), ...((values || each.length > 0) && { values: flat(values as Values, "values") }) };
    },
    lit,
  };
}

function lit(values: Readonly<Record<string, unknown>>): Values {
  return values as Values;
}

function tooMany(textures: readonly string[]): string {
  return `reads ${textures.length} textures, and ${MOST_TEXTURES} is the most`;
}

function refusing(what: string, name: string): (why: string) => never {
  return (why) => {
    throw new ScenaError(`The ${what} ${name} ${why}.`, { code: "INVALID_SHADING" });
  };
}

function checked<T extends string, V extends Kinds, S extends Kinds>(what: string, { name, textures = [], values = {} as V, scene = {} as S, facts = {}, surface }: Written<T, V, S>): { base: Base<T, V, S>; refuse: (why: string) => never } {
  const refuse: (why: string) => never = refusing(what, name);
  if (textures.length > MOST_TEXTURES) refuse(tooMany(textures));
  if (new Set(textures).size < textures.length) refuse("names a texture twice");
  checkTextureNames(textures, refuse);
  for (const one of [...textures, ...Object.keys(values), ...Object.keys(scene), ...Object.keys(facts)]) {
    if (!NAME.test(one) || one.startsWith("scena_") || one.startsWith("has_")) refuse(`names something ${one}: a name is lowercase letters, digits and _, starts with a letter, and not with scena_ or has_`);
  }
  for (const [one, kind] of [...Object.entries(values), ...Object.entries(scene), ...Object.entries(facts)]) if (!KIND.test(kind)) refuse(`declares ${one} as ${kind}, which is not a type a value can have`);
  for (const [one, kind] of Object.entries(facts)) if (kind.includes("[")) refuse(`declares the fact ${one} as ${kind}, and a fact cannot be an array`);
  if (surface !== undefined && !/\bvoid\s+surface\s*\(/.test(surface)) refuse("has a surface with no `void surface(inout Surface s, Light l)`");
  return { base: { name, textures, values, scene, facts, surface: surface ?? null }, refuse };
}

// Only the declarations and shader sources cross a worker boundary.
type Declaration = Omit<Shading, "lit" | "material" | "layers"> & { layers: Omit<Layer, "lit">[] };

export function declaration({ lit: _lit, material: _material, layers, ...base }: Shading): Declaration {
  return { ...base, layers: layers.map(({ lit: _lit, ...layer }) => layer) };
}

export function declared({ layers, ...base }: Declaration): Shading {
  return worn({ ...base, layers: layers.map(layer => ({ ...layer, lit })) });
}
