/** How a texture's bytes are laid out: RGBA, or a block format. */
export type Format = "rgba8" | "bc1" | "bc2" | "bc3" | "bc4" | "bc5" | "bc7";

/** Red, green, blue or alpha. */
export type Channel = 0 | 1 | 2 | 3;

/** A rectangle of texels. */
export type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

/** A texture's bytes, the caller's again once handed over, and how they are read. A file read two ways is held twice, under two names. */
export type Texture = {
  readonly format: Format;
  /** The size of the largest level in `data`. */
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  /** How many levels `data` holds, largest first: 1 where left out, and the rest are made. */
  readonly levels?: number;
  /** Folded down on the GPU to this size, a whole fraction of its own, to save its memory. */
  readonly drawn?: readonly [number, number];
  /** Whether its colour is stored as sRGB, as a picture's is, or as plain numbers. */
  readonly srgb: boolean;
  /** Read as a cut: one where a channel is at least `from`, 0 to 1, and nothing elsewhere, however small it is drawn. */
  readonly keep?: { readonly channel: Channel; readonly from: number };
  /** What lies past its edges: `clamp`, the edge itself, where left out. */
  readonly wrap?: "clamp" | "repeat";
};
