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

/** What a look says of a pixel to whoever comes after, by name: a value of one kind, never a row. */
export type Facts = Readonly<Record<string, Single>>;

/** What a look and a layer both are told: the names they read, and their GLSL. */
type Written<T extends string, V extends Kinds, S extends Kinds> = {
  /** What a material calls it. */
  readonly name: string;
  /** Textures it reads, each a `sampler2D` of its name, with `has_<name>` beside it. */
  readonly textures?: readonly T[];
  /** What a material sets, read as `material.<name>`; one not set is zero. */
  readonly values?: V;
  /** What a frame sets for every draw, read as `scene.<name>`. */
  readonly scene?: S;
  /** What `surface` tells the functions after it, a look's to its layers too: `facts.<name>`, zero until it is set. */
  readonly facts?: Facts;
  /** `void surface(inout Surface s, Light l)`: what is there. */
  readonly surface?: string;
};

/** What `shading` is told. */
export type Recipe<T extends string, V extends Kinds, S extends Kinds> = Written<T, V, S> & {
  /** `vec3 shade(Surface s, Light l)`: how light meets it, in linear light. */
  readonly shade: string;
  /** `vec3 outline(Surface s, vec3 line)`: the colour of the line round it, where `line` is what the frame says. */
  readonly outline?: string;
  /** The shading worn while this one compiles; without one held, the frame waits. */
  readonly until?: string;
};

/** What `layer` is told: `surface`, `shade` or both. */
export type LayerRecipe<T extends string, V extends Kinds, S extends Kinds> = Written<T, V, S> & {
  /** `vec3 shade(Surface s, Light l, vec3 under)`: the light a pixel sends back, over what is under it. */
  readonly shade?: string;
};

/** What is laid over any look: a film of oil, a cut, a glow. */
export type Layer<N extends string = string, T extends string = string, V extends Kinds = Kinds, S extends Kinds = Kinds> = Omit<Base<T, V, S>, "name"> & {
  readonly name: N;
  readonly shade: string | null;
  /** Its values for a whole frame, for `Frame.scene`, whatever it is laid on. */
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

/** A look: what it reads, how it shades, and `material` to wear it by. */
export type Shading<T extends string = string, V extends Kinds = Kinds, S extends Kinds = Kinds, L extends Layer = Layer> = Base<T, V, S> & {
  readonly shade: string;
  readonly outline: string | null;
  readonly until: string | null;
  /** The name it was first made by: its own, or that of the look its layers lie on. */
  readonly look: string;
  /** Laid over it, the first undermost. */
  readonly layers: readonly L[];
  /** A material that wears it, its textures and values checked as it is typed, and each layer's by the layer's name. */
  material(worn?: Worn<T, V>, layers?: Over<L>): Material;
  /** Its values for a whole frame, for `Frame.scene`, whatever is laid over it. */
  lit(values: Setting<S>): Values;
};

type Dressed = Pick<Material, "textures" | "values">;
type Over<L extends Layer> = [L] extends [never] ? Readonly<Record<string, never>> : { readonly [One in L as One["name"]]?: Pick<Worn<One["textures"][number], One["values"]>, "textures" | "values"> };
type Setting<K extends Kinds> = { readonly [Name in keyof K]?: Given<K[Name]> };

/** A material without its shading's name, held to what that shading declares. */
export type Worn<T extends string, V extends Kinds> = Omit<Material, "shading" | "textures" | "values"> & {
  readonly textures?: { readonly [K in T]?: string };
  readonly values?: Setting<V>;
};

/** The most textures a shading may read, its layers' among them: WebGL2 promises sixteen, and the viewer binds five of its own. */
export const MOST_TEXTURES = 11;

const NAME = /^[a-z][a-z0-9_]*$/;
/** With no `_`, or two layers' names could come to one; the rest begin what GLSL or Scena keeps for itself. */
const LAYER = /^(?!(?:gl|webgl|has|scena)$)[a-z][a-z0-9]*$/;
const TAKEN = new Set(["material", "scene", "facts", "surface", "shade", "outline", "reaches", "closed", "mapped", "to_eye", "to_eye_direction", "srgb_to_linear", "linear_to_srgb"]);
const KIND = /^(float|int|i?vec[234]|mat4)(\[[1-9]\d*\])?$/;

/** Make a shading. Refused at once, by name, where a name or a kind cannot be read or there are too many textures. */
export function shading<const T extends string = never, const V extends Kinds = Record<never, Kind>, const S extends Kinds = Record<never, Kind>>(recipe: Recipe<T, V, S>): Shading<T, V, S, never> {
  const { shade, outline = null, until = null } = recipe;
  const { base, refuse } = checked("shading", recipe);
  if (!/\bvec3\s+shade\s*\(/.test(shade)) refuse("has no `vec3 shade(Surface s, Light l)`");
  if (outline !== null && !/\bvec3\s+outline\s*\(/.test(outline)) refuse("has an outline with no `vec3 outline(Surface s, vec3 line)`");
  return worn({ ...base, shade, outline, until, look: recipe.name, layers: [] });
}

/** Make a layer, for `layered` to lay over a look. Refused as a shading is. */
export function layer<const N extends string, const T extends string = never, const V extends Kinds = Record<never, Kind>, const S extends Kinds = Record<never, Kind>>(recipe: LayerRecipe<T, V, S> & { readonly name: N }): Layer<N, T, V, S> {
  const { name, shade = null } = recipe;
  const { base, refuse } = checked("layer", recipe);
  if (!LAYER.test(name)) refuse("is no name for a layer: one is lowercase letters and digits, and neither gl, webgl, has nor scena");
  if (shade === null && base.surface === null) refuse("has neither a surface nor a shade");
  if (shade !== null && !/\bvec3\s+shade\s*\(/.test(shade)) refuse("has no `vec3 shade(Surface s, Light l, vec3 under)`");
  return { ...base, name, shade, lit };
}

/**
 * `look` with `layers` over it, the first undermost: a shading of its own, named `look+layer`, to be held like any other.
 * Until it compiles the look alone is worn, where that is held. What each layer names is its own, whatever the look or
 * another calls theirs; only facts are shared.
 */
export function layered<T extends string, V extends Kinds, S extends Kinds, K extends Layer, const L extends readonly Layer[]>(look: Shading<T, V, S, K>, ...layers: L): Shading<T, V, S, K | L[number]>;
export function layered<const L extends readonly Layer[]>(look: Shading, ...layers: L): Shading<string, Kinds, Kinds, Layer | L[number]>;
export function layered(look: Shading, ...over: readonly Layer[]): Shading {
  const layers = [...look.layers, ...over];
  const names = [look.look, ...layers.map((one) => one.name)];
  const refuse = refusing("shading", names.join("+"));
  if (new Set(names).size < names.length) refuse("wears one name twice");
  const textures = [...look.textures, ...over.flatMap((one) => one.textures.map((texture) => within(one, texture)))];
  if (textures.length > MOST_TEXTURES) refuse(`reads ${textures.length} textures, and ${MOST_TEXTURES} is the most`);
  for (const part of ["textures", "values", "scene"] as const) {
    const own = new Set(part === "textures" ? look.textures : Object.keys(look[part]));
    for (const one of over) {
      const twice = (part === "textures" ? one.textures : Object.keys(one[part])).find((each) => own.has(within(one, each)));
      if (twice !== undefined) refuse(`names something ${within(one, twice)}, as its layer ${one.name}'s ${twice} is called in it`);
    }
  }
  const facts: Record<string, Single> = { ...look.facts };
  for (const one of over) {
    for (const [fact, kind] of Object.entries(one.facts)) {
      if ((facts[fact] ?? kind) !== kind) refuse(`says ${fact} is a ${facts[fact]}, and its layer ${one.name} a ${kind}`);
      facts[fact] = kind;
    }
  }
  return worn({ ...look, name: names.join("+"), textures, facts, until: look.name, layers });
}

/** What a layer's own name is among those of the look it lies on. */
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
      if (stranger) refusing("shading", name)(`wears no layer ${stranger[0]}`);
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

function refusing(what: string, name: string): (why: string) => never {
  return (why) => {
    throw new ScenaError(`The ${what} ${name} ${why}.`);
  };
}

function checked<T extends string, V extends Kinds, S extends Kinds>(what: string, { name, textures = [], values = {} as V, scene = {} as S, facts = {}, surface }: Written<T, V, S>): { base: Base<T, V, S>; refuse: (why: string) => never } {
  const refuse: (why: string) => never = refusing(what, name);
  if (textures.length > MOST_TEXTURES) refuse(`reads ${textures.length} textures, and ${MOST_TEXTURES} is the most`);
  if (new Set(textures).size < textures.length) refuse("names a texture twice");
  for (const one of textures) if (TAKEN.has(one)) refuse(`names a texture ${one}, which is a word of Scena's`);
  for (const one of [...textures, ...Object.keys(values), ...Object.keys(scene), ...Object.keys(facts)]) {
    if (!NAME.test(one) || one.startsWith("scena_") || one.startsWith("has_")) refuse(`names something ${one}: a name is lowercase letters, digits and _, and begins with neither scena_ nor has_`);
  }
  for (const [one, kind] of [...Object.entries(values), ...Object.entries(scene), ...Object.entries(facts)]) if (!KIND.test(kind)) refuse(`says ${one} is a ${kind}, which is no kind of value`);
  for (const [one, kind] of Object.entries(facts)) if (kind.includes("[")) refuse(`says the fact ${one} is a row, ${kind}`);
  if (surface !== undefined && !/\bvoid\s+surface\s*\(/.test(surface)) refuse("has a surface with no `void surface(inout Surface s, Light l)`");
  return { base: { name, textures, values, scene, facts, surface: surface ?? null }, refuse };
}
