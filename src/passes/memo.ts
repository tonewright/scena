import type { Textures } from "../gpu/textures.ts";
import type { Stage } from "./stage.ts";

/**
 * Compare the geometry and coverage inputs of the shadow and relief passes in place.
 * A highlight or a shading's values do not count.
 */
export class Memo {
  private readonly seen: number[] = [];
  private at = 0;
  private same = false;

  /** Whether `stage` has the same inputs as the last one. Remembers it either way. */
  holds({ frame, items, width, height, centre, radius }: Stage, textures: Textures): boolean {
    this.at = 0;
    this.same = true;
    this.see(width);
    this.see(height);
    // A non-casting sheet can still change the shadow projection bounds.
    this.all(centre);
    this.see(radius);
    this.all(frame.camera.projection);
    let stood: Float32Array | null = null;
    for (const { draw, geometry, first, count, placed } of items) {
      if (placed.eyes !== stood) this.all((stood = placed.eyes));
      this.see(geometry.version);
      this.see(first);
      this.see(count);
      this.see(draw.shadow === false ? 0 : 1);
      this.see(draw.material.screen === "foreground" ? 1 : draw.material.screen === "detail" ? 2 : 0);
      // A solid part's colour is not an input, so painting on it does not redraw these passes.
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

  /** Forget the last inputs, so the next frame draws both passes. */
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
