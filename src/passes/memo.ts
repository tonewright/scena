import type { Textures } from "../gpu/textures.ts";
import type { Stage } from "./stage.ts";

/**
 * Whether what the shadow and the relief read of a frame is what they were last drawn from, as a highlight or a shading's
 * values leave it. Told in place, so that asking makes nothing.
 */
export class Memo {
  private readonly seen: number[] = [];
  private at = 0;
  private same = false;

  /** Whether `stage` reads as the last one did; remembers it either way. */
  holds({ frame, items, width, height }: Stage, textures: Textures): boolean {
    this.at = 0;
    this.same = true;
    this.see(width);
    this.see(height);
    this.all(frame.camera.projection);
    this.all(frame.light.key.to);
    let stood: Float32Array | null = null;
    for (const { draw, geometry, first, count, placed } of items) {
      if (placed.eyes !== stood) this.all((stood = placed.eyes));
      this.see(geometry.version);
      this.see(first);
      this.see(count);
      this.see(draw.shadow === false ? 0 : 1);
      // A solid part's colour is not read, so painting on it moves nothing here.
      const holed = draw.material.coverage !== undefined && draw.material.coverage !== "solid";
      this.see(holed ? (draw.material.cutoff ?? 0.5) : -1);
      this.see(holed ? textures.stateOf(draw.material.base) : -1);
      this.see(textures.stateOf(draw.material.cut));
    }
    if (this.seen.length !== this.at) {
      this.seen.length = this.at;
      this.same = false;
    }
    return this.same;
  }

  /** Hold nothing: the next frame is drawn from anew. */
  clear(): void {
    this.seen.length = 0;
  }

  private all(values: ArrayLike<number>): void {
    for (let i = 0; i < values.length; i++) this.see(values[i]);
  }

  private see(value: number): void {
    if (this.seen[this.at] !== value) {
      this.seen[this.at] = value;
      this.same = false;
    }
    this.at++;
  }
}
