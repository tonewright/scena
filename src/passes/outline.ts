import type { Gpu } from "../gpu/gpu.ts";
import type { Program } from "../gpu/program.ts";
import type { Textures } from "../gpu/textures.ts";
import { COVERAGE, HEAD, vertexOf } from "../glsl/chunks.ts";
import type { Pass } from "./pass.ts";
import { drawEach, type Stage } from "./stage.ts";

// The least a line may be, in the drawing buffer's pixels: thinner, it reads as dashes.
const HAIRLINE = 1;

// Not an inverted hull: culling would leave holes in single-sided cards, so the shell is sunk behind the shape instead.
const SHELL = `vec4 clip = scena_projection * vec4(scena_eye, 1.0);
  vec2 way = (scena_projection * vec4(scena_facing, 0.0)).xy;
  float along = length(way);
  float wide = scena_taper < 0 ? 1.0 : scena_a_colour[scena_taper];
  if (along > 1e-6) clip.xy += way / along * scena_wide * wide * clip.w;
  clip.z += 0.004 * clip.w;
  gl_Position = clip;`;

const FRAGMENT = `${HEAD}
in vec2 scena_uv;
uniform vec4 line;
${COVERAGE}
out vec4 drawn;

void main() {
  drawn = vec4(line.rgb, scena_share(scena_covered(scena_uv) * line.a));
}`;

/** The line round each draw: its own triangles again, pushed out along the way they face, behind the shape. */
export class Outlines implements Pass {
  readonly programs: readonly Program[];
  private readonly program: Program;

  constructor(private readonly gpu: Gpu) {
    this.program = gpu.compile({ name: "The outline", vertex: vertexOf(SHELL, "uniform vec2 scena_wide;\nuniform int scena_taper;"), fragment: FRAGMENT });
    this.programs = [this.program];
  }

  draw({ frame, items, width, height, scale }: Stage, textures: Textures): void {
    const { outline } = frame;
    if (!outline) return;
    drawEach(this.gpu, textures, this.program, items.filter(({ draw }) => draw.outline !== false), ({ draw }) => {
      const { colour: [r, g, b], width: thick, taper = -1 } = { ...outline, ...(draw.outline || {}) };
      const wide = Math.max(thick * scale, HAIRLINE) * 2;
      this.program.vec4("line", [r, g, b, draw.material.opacity ?? 1]);
      this.program.vec2("scena_wide", wide / width, wide / height);
      this.program.int("scena_taper", taper);
      return 0;
    });
  }

  dispose(): void {
    this.gpu.drop(this.program);
  }
}
