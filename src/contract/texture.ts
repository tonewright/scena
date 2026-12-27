/** A texture's storage: RGBA, or a block format. */
export type Format = "rgba8" | "bc1" | "bc2" | "bc3" | "bc4" | "bc5" | "bc7";

/** Red, green, blue or alpha. */
export type Channel = 0 | 1 | 2 | 3;

/** A rectangle of texels. */
export type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

/**
 * A texture. Do not change `data` or transfer its buffer until the viewer's `ready()` resolves, because a large texture
 * is uploaded in parts. To read a file in two ways, add it twice under two names.
 */
export type Texture = {
  readonly format: Format;
  /** The size of the largest level in `data`. */
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  /**
   * How many mip levels `data` holds, largest first. 1 by default. The rest are generated, except for a block format with
   * more than one, which is drawn with those it has. With `drawn` or `keep`, all are made from the largest.
   */
  readonly levels?: number;
  /** Shrink it on the GPU to this size, which must divide its own, to save memory. */
  readonly drawn?: readonly [number, number];
  /** Whether its colours are sRGB, as in most images, or plain numbers. */
  readonly srgb: boolean;
  /** Turn it into a mask: 1 where the channel is at least `from` (0 to 1), 0 elsewhere. Applied before mips are made. */
  readonly keep?: { readonly channel: Channel; readonly from: number };
  /** What is read past its edges. `clamp` by default. */
  readonly wrap?: "clamp" | "repeat";
};
