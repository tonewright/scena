import { covered } from "../glsl/coverage.ts";
import type { Gpu } from "../gpu/gpu.ts";
import type { Program } from "../gpu/program.ts";
import type { Textures } from "../gpu/textures.ts";
import { COVERAGE, HEAD, vertexOf } from "../glsl/chunks.ts";
import { SHELL, SHELL_NEEDS } from "../glsl/shell.ts";
import type { Pass } from "./pass.ts";
import { drawEach, type Item, type Stage } from "./stage.ts";
import type { Surfaces } from "./surface.ts";

// The thinnest a line may be, in the drawing buffer's pixels. A thinner one looks dashed.
const HAIRLINE = 1;

const fragment = (samples: number) => `${HEAD}
in vec2 scena_uv;
uniform vec4 scena_line;
${COVERAGE}
${covered(samples)}

void main() {
  scena_write(scena_line.rgb, scena_covered(scena_uv) * scena_line.a);
}`;

/**
 * Draws the line around each draw: the same triangles pushed out along their normals, behind the surface, in the colour
 * from the shading or the frame.
 */
export class Outlines implements Pass {
  readonly programs: readonly Program[];
  private readonly program: Program;

  constructor(private readonly gpu: Gpu) {
    this.program = gpu.compile({ name: "The outline", vertex: vertexOf(SHELL, SHELL_NEEDS), fragment: fragment(gpu.samples) });
    this.programs = [this.program];
  }

  draw({ frame, items, width, height, scale }: Stage, textures: Textures, surfaces: Surfaces): void {
    const { outline } = frame;
    if (!outline) return;
    const set = (program: Program, { draw }: Item) => {
      const { colour: [r, g, b], width: thick, taper = -1, perspective } = { ...outline, ...(draw.outline || {}) };
      const wide = Math.max(thick * scale, HAIRLINE) * 2;
      program.vec4("scena_line", [r, g, b, draw.material.opacity ?? 1]);
      program.vec2("scena_wide", wide / width, wide / height);
      program.int("scena_taper", taper);
      program.int("scena_perspective", perspective ? 1 : 0);
    };
    const plain = surfaces.outline(items.filter(({ draw }) => draw.outline !== false), textures, set);
    drawEach(this.gpu, textures, this.program, plain, (item) => {
      set(this.program, item);
      return 0;
    });
  }

  dispose(): void {
    this.gpu.drop(this.program);
  }
}
