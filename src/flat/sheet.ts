import type { Channel, Format, Rect } from "../contract/texture.ts";
import { BLOCK_FORMATS, bytesOf as levelBytes, levelsOf, sideOf } from "../gpu/formats.ts";

/** How a sheet's file stores it: every format a mesh wears, and two more that only a flat view reads. */
export type SheetFormat = Format | "bgra8" | "r8";

/** A texture as its file holds it: its storage, its size, and how many levels the file has. */
export type Sheet = { readonly format: SheetFormat; readonly srgb: boolean; readonly width: number; readonly height: number; readonly levels: number };

/** What is shown of a sheet, and where. */
export type Look = {
  /** The point of the largest level at the canvas's middle, in its texels. */
  readonly centre: readonly [number, number];
  /** Texels of the largest level a pixel of the canvas spans. */
  readonly scale: number;
  /** One channel alone; its colours where left out. */
  readonly channel?: Channel;
  /** Alpha laid over a checker, rather than left out. */
  readonly checker?: boolean;
  /** Each value of a channel alone in a colour of its own, as a map of numbers is read. */
  readonly categories?: boolean;
  /** A level to show, in place of the one the scale calls for. */
  readonly level?: number;
  /** Which of the marks held are drawn over it. */
  readonly marks?: MarksShown;
};

/** What to draw over a sheet: how a mesh lies on it, its seams, and the texels several places of the mesh share. */
export type MarksShown = { readonly mesh?: boolean; readonly seams?: boolean; readonly shared?: boolean };

/** How a mesh lies on a sheet, in UVs. */
export type MarksData = {
  /** Two UV ends an edge. */
  readonly edges: Float32Array;
  /** Two edges a seam: the two places of the sheet that meet there. */
  readonly seams: Float32Array;
  /** How many places of the mesh share each texel of a `width` by `height` grid. */
  readonly shared: Uint8Array;
  readonly width: number;
  readonly height: number;
};

/** One texel as its file stores it, `values` from 0 to 255, and where it lies on the largest level. */
export type Texel = { readonly x: number; readonly y: number; readonly level: number; readonly values: readonly [number, number, number, number] };

/**
 * What to hand over before a level can be drawn: levels `from` up to `to` of the file, as it stores them or as RGBA
 * where the GPU cannot take its blocks; or of those made for a file that has only its largest.
 */
export type Lack = { readonly of: "file"; readonly decoded: boolean; readonly from: number; readonly to: number } | { readonly of: "made"; readonly from: number; readonly to: number };

/** A level, or a rectangle of it, drawn in place of the sheet's own: RGBA rows, colour as the file stores it. */
export type Painted = { readonly level: number; readonly data: Uint8Array; readonly region?: Rect };

/** How many bytes a level of `sheet` takes in its file. */
export function bytesOf(sheet: Sheet, level: number): number {
  const [width, height] = sideOf(sheet.width, sheet.height, level);
  return sheet.format === "r8" ? width * height : levelBytes(sheet.format === "bgra8" ? "rgba8" : sheet.format, width, height);
}

/** How many levels `sheet` is drawn through: its file's, or all its size has where the file has only the largest. */
export function chainOf({ levels, width, height }: Sheet): number {
  return levels > 1 ? levels : levelsOf(width, height);
}

/** The largest level a view of `scale` texels a pixel draws from: what to read before showing it. */
export function levelFor(sheet: Sheet, scale: number): number {
  return Math.min(chainOf(sheet) - 1, Math.max(0, Math.floor(Math.log2(Math.max(scale, 1)))));
}

export function isBlocks(format: SheetFormat): format is keyof typeof BLOCK_FORMATS {
  return format in BLOCK_FORMATS;
}

/** Whether its colour is stored as sRGB: a sheet of one channel holds none. */
export function isColour({ srgb, format }: Sheet): boolean {
  return srgb && format !== "r8";
}
