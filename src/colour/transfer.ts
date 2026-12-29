import { ScenaError } from "../contract/error.ts";
import type { Vec3 } from "../math/vector.ts";

/** Convert one sRGB value (0 to 1) to linear light. */
export function toLinear(stored: number): number {
  return stored <= 0.04045 ? stored / 12.92 : ((stored + 0.055) / 1.055) ** 2.4;
}

/** Convert one linear value (0 to 1) to sRGB. */
export function toSrgb(light: number): number {
  return light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055;
}

/** Convert a CSS colour, `#5af` or `#55aaff`, to linear light. Throws a `ScenaError` for anything else. */
export function css(hex: string): Vec3 {
  const digits = /^#(?:([0-9a-f]{3})|([0-9a-f]{6}))$/i.exec(hex);
  if (!digits) throw new ScenaError(`${hex} is not a colour: write #rgb or #rrggbb.`, { code: "INVALID_COLOUR" });
  const wide = digits[2] ?? digits[1].replace(/./g, "$&$&");
  const channel = (at: number) => toLinear(parseInt(wide.slice(at, at + 2), 16) / 255);
  return [channel(0), channel(2), channel(4)];
}

/** The same two curves in GLSL. */
export const TRANSFER = `
vec3 srgb_to_linear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

vec3 linear_to_srgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}`;
