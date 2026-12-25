import type { Gpu } from "../gpu/gpu.ts";
import type { Program } from "../gpu/program.ts";
import type { Textures } from "../gpu/textures.ts";
import { COVERAGE, HEAD, vertexOf } from "../glsl/chunks.ts";
import { SHELL, SHELL_NEEDS } from "../glsl/shell.ts";
import type { Pass } from "./pass.ts";
import { drawEach, type Item, type Stage } from "./stage.ts";
import type { Surfaces } from "./surface.ts";

// The least a line may be, in the drawing buffer's pixels: thinner, it reads as dashes.
const HAIRLINE = 1;

const FRAGMENT = `${HEAD}
in vec2 scena_uv;
uniform vec4 scena_line;
${COVERAGE}
out vec4 drawn;

void main() {
  drawn = vec4(scena_line.rgb, scena_share(scena_covered(scena_uv) * scena_line.a));
}`;

/** The line round each draw: its own triangles again, pushed out along the way they face, behind the shape, in the colour its shading gives it or the frame's. */
export class Outlines implements Pass {
  readonly programs: readonly Program[];
  private readonly program: Program;

  constructor(private readonly gpu: Gpu) {
    this.program = gpu.compile({ name: "The outline", vertex: vertexOf(SHELL, SHELL_NEEDS), fragment: FRAGMENT });
    this.programs = [this.program];
  }

  draw({ frame, items, width, height, scale }: Stage, textures: Textures, surfaces: Surfaces): void {
    const { outline } = frame;
    if (!outline) return;
    const set = (program: Program, { draw }: Item) => {
      const { colour: [r, g, b], width: thick, taper = -1 } = { ...outline, ...(draw.outline || {}) };
      const wide = Math.max(thick * scale, HAIRLINE) * 2;
      program.vec4("scena_line", [r, g, b, draw.material.opacity ?? 1]);
      program.vec2("scena_wide", wide / width, wide / height);
      program.int("scena_taper", taper);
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
