import type { Channel, Format, Rect } from "../contract/texture.ts";
import { BLOCK_FORMATS, bytesOf as levelBytes, levelsOf, sideOf } from "../gpu/formats.ts";

/** A texture's stored format: the viewer's formats, plus two for the flat view only. */
export type SheetFormat = Format | "bgra8" | "r8";

/** A texture file's format, size and number of levels. */
export type Sheet = { readonly format: SheetFormat; readonly srgb: boolean; readonly width: number; readonly height: number; readonly levels: number };

/** Which part of a sheet is shown, and how. */
export type Look = {
  /** The texel of the largest level at the canvas's centre. */
  readonly centre: readonly [number, number];
  /** Texels of the largest level per canvas pixel. */
  readonly scale: number;
  /** Show one channel; all colours if omitted. */
  readonly channel?: Channel;
  /** Show alpha over a checkerboard. Alpha is ignored by default. */
  readonly checker?: boolean;
  /** Give each value of the single channel its own colour, for ID maps. */
  readonly categories?: boolean;
  /** A mip level to show instead of the one the scale needs. */
  readonly level?: number;
  /** Which marks to draw. */
  readonly marks?: MarksShown;
};

/** Marks to draw over a sheet: the mesh's edges, its seams, and texels used by several places of the mesh. */
export type MarksShown = { readonly mesh?: boolean; readonly seams?: boolean; readonly shared?: boolean };

/** How a mesh lies on a sheet, in UVs. */
export type MarksData = {
  /** Four numbers per edge: the UVs of its two ends. */
  readonly edges: Float32Array;
  /** Two edges per seam: the two places in UV space that meet there. */
  readonly seams: Float32Array;
  /** How many places of the mesh use each texel of a `width` by `height` grid. */
  readonly shared: Uint8Array;
  readonly width: number;
  readonly height: number;
};

/** A texel's stored `values`, 0 to 255, and its position on the largest level. */
export type Texel = { readonly x: number; readonly y: number; readonly level: number; readonly values: readonly [number, number, number, number] };

/**
 * Levels to pass before drawing: `from` up to but not including `to`, either as stored in the file, or as RGBA (`decoded`) if the GPU
 * cannot read its format. `made` asks for mip levels you generate, for a file that has only its largest.
 */
export type Lack = { readonly of: "file"; readonly decoded: boolean; readonly from: number; readonly to: number } | { readonly of: "made"; readonly from: number; readonly to: number };

/** A level, or a rectangle of it, drawn over the sheet: RGBA rows, sRGB if the sheet is. */
export type Painted = { readonly level: number; readonly data: Uint8Array; readonly region?: Rect };

/** How many bytes a level of `sheet` takes in its file. */
export function bytesOf(sheet: Sheet, level: number): number {
  const [width, height] = sideOf(sheet.width, sheet.height, level);
  return sheet.format === "r8" ? width * height : levelBytes(sheet.format === "bgra8" ? "rgba8" : sheet.format, width, height);
}

/** How many levels `sheet` is drawn with: the file's, or a full mip chain if the file has only one. */
export function chainOf({ levels, width, height }: Sheet): number {
  return levels > 1 ? levels : levelsOf(width, height);
}

/** The largest level a view at this `scale` needs. */
export function levelFor(sheet: Sheet, scale: number): number {
  return Math.min(chainOf(sheet) - 1, Math.max(0, Math.floor(Math.log2(Math.max(scale, 1)))));
}

export function isBlocks(format: SheetFormat): format is keyof typeof BLOCK_FORMATS {
  return format in BLOCK_FORMATS;
}

/** Whether its colours are sRGB. A sheet with one channel has none. */
export function isColour({ srgb, format }: Sheet): boolean {
  return srgb && format !== "r8";
}
