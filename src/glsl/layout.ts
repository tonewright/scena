import { ScenaError } from "../contract/error.ts";
import type { Kinds, Single, Values } from "../contract/shading.ts";

/**
 * The position of one value in a uniform block, in four-byte words: `each` words per entry, `stride` between entries.
 */
type Place = { readonly at: number; readonly each: number; readonly stride: number; readonly count: number; readonly whole: boolean };

/** The layout of a uniform block's values, by GLSL's std140 rules. */
export type Layout = { readonly places: ReadonlyMap<string, Place>; readonly words: number };

/** A block's numbers, viewed as floats and as integers. */
export type Words = { readonly floats: Float32Array; readonly ints: Int32Array };

const EACH: Record<Single, number> = { float: 1, int: 1, vec2: 2, ivec2: 2, vec3: 3, ivec3: 3, vec4: 4, ivec4: 4, mat4: 16 };

export function wordsOf(count: number): Words {
  const bytes = new ArrayBuffer(count * 4);
  return { floats: new Float32Array(bytes), ints: new Int32Array(bytes) };
}

/** Lay out `kinds` in order, after `head` words that belong to the viewer. */
export function layoutOf(kinds: Kinds, head: number): Layout {
  const places = new Map<string, Place>();
  let at = head;
  for (const [name, kind] of Object.entries(kinds)) {
    const [, single, row] = /^(\w+?)(?:\[(\d+)\])?$/.exec(kind) as unknown as [string, Single, string | undefined];
    const each = EACH[single];
    const step = row !== undefined || each > 2 ? 4 : each;
    const stride = row !== undefined ? Math.max(each, 4) : each;
    const count = row === undefined ? 1 : Number(row);
    at = Math.ceil(at / step) * step;
    places.set(name, { at, each: single === "mat4" ? 16 : each, stride: Math.ceil(stride / 4) * 4 || 4, count, whole: single.startsWith("i") });
    at += row === undefined ? each : Math.ceil(stride / 4) * 4 * count;
  }
  return { places, words: Math.ceil(at / 4) * 4 };
}

/**
 * Write `values` into the block at `from`. Missing values are zero. A value that does not fit throws, or is skipped if
 * `loose`.
 */
export function write(layout: Layout, values: Values | undefined, into: Words, from: number, whose: string, loose = false): void {
  for (const [name, value] of Object.entries(values ?? {})) {
    if (value === undefined) continue;
    const place = layout.places.get(name);
    if (!place) {
      if (loose) continue;
      throw new ScenaError(`${whose} declares no value ${name}.`, { code: "INVALID_SHADING" });
    }
    const to = place.whole ? into.ints : into.floats;
    const fits = typeof value === "number" ? place.each === 1 && place.count === 1 : value.length <= place.each * place.count && value.length % place.each === 0;
    if (!fits && loose) continue;
    if (typeof value === "number") {
      if (!fits) throw new ScenaError(`${whose} takes ${place.each * place.count} numbers for ${name}, and was given one.`, { code: "INVALID_SHADING" });
      to[from + place.at] = value;
      continue;
    }
    if (!fits) {
      throw new ScenaError(`${whose} takes ${place.each * place.count} numbers for ${name}, and was given ${value.length}.`, { code: "INVALID_SHADING" });
    }
    for (let i = 0; i < value.length; i++) to[from + place.at + Math.floor(i / place.each) * place.stride + (i % place.each)] = value[i];
  }
}
