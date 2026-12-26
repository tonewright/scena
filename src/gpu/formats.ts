import type { Format } from "../contract/texture.ts";

type Blocks = { readonly extension: string; readonly linear: number; readonly srgb: number | null; readonly bytes: number };

const S3TC = "WEBGL_compressed_texture_s3tc";
const RGTC = "EXT_texture_compression_rgtc";

/** Each block format's WebGL constants, and the bytes in one 4 by 4 block. */
export const BLOCK_FORMATS: Readonly<Record<Exclude<Format, "rgba8">, Blocks>> = {
  bc1: { extension: S3TC, linear: 0x83f1, srgb: 0x8c4d, bytes: 8 },
  bc2: { extension: S3TC, linear: 0x83f2, srgb: 0x8c4e, bytes: 16 },
  bc3: { extension: S3TC, linear: 0x83f3, srgb: 0x8c4f, bytes: 16 },
  bc4: { extension: RGTC, linear: 0x8dbb, srgb: null, bytes: 8 },
  bc5: { extension: RGTC, linear: 0x8dbd, srgb: null, bytes: 16 },
  bc7: { extension: "EXT_texture_compression_bptc", linear: 0x8e8c, srgb: 0x8e8d, bytes: 16 },
};

/** The formats this GPU can read without conversion. */
export function formatsOf(gl: WebGL2RenderingContext): readonly Format[] {
  const srgb = gl.getExtension("WEBGL_compressed_texture_s3tc_srgb") !== null;
  const taken = (Object.entries(BLOCK_FORMATS) as [Format, Blocks][]).filter(([, { extension }]) => gl.getExtension(extension) !== null && (extension !== S3TC || srgb));
  return ["rgba8", ...taken.map(([format]) => format)];
}

/** The WebGL format a texture of this format is stored in. A block format without sRGB is stored as plain numbers. */
export function storedAs(gl: WebGL2RenderingContext, format: Format, srgb: boolean): number {
  if (format === "rgba8") return srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8;
  return (srgb ? BLOCK_FORMATS[format].srgb : null) ?? BLOCK_FORMATS[format].linear;
}

/** The width and height of a texture's level. */
export function sideOf(width: number, height: number, level: number): readonly [number, number] {
  return [Math.max(1, Math.floor(width / 2 ** level)), Math.max(1, Math.floor(height / 2 ** level))];
}

/** How many bytes a level of this size takes. */
export function bytesOf(format: Format, width: number, height: number): number {
  return format === "rgba8" ? width * height * 4 : Math.ceil(width / 4) * Math.ceil(height / 4) * BLOCK_FORMATS[format].bytes;
}

/** How many levels a texture of this size has, down to one texel. */
export function levelsOf(width: number, height: number): number {
  return Math.floor(Math.log2(Math.max(width, height, 1))) + 1;
}
