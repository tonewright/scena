import type { Gpu } from "../gpu/gpu.ts";
import type { Program } from "../gpu/program.ts";
import { picture, read, targetOf } from "../gpu/target.ts";
import type { Textures } from "../gpu/textures.ts";
import { COVERAGE, HEAD, vertexOf } from "../glsl/chunks.ts";
import type { Pass } from "./pass.ts";
import { drawEach, type Stage } from "./stage.ts";

const FRAGMENT = `${HEAD}
in vec2 scena_uv;
uniform vec4 id;
${COVERAGE}
out vec4 picked;

void main() {
  if (scena_covered(scena_uv) < 0.5) discard;
  picked = id;
}`;

/** Finds the draw under a pixel, by drawing every draw's number into a one-pixel target. */
export class Picker implements Pass {
  readonly programs: readonly Program[];
  private readonly program: Program;
  private readonly colour: WebGLTexture;
  private readonly depth: WebGLTexture;
  private readonly target: WebGLFramebuffer;

  constructor(private readonly gpu: Gpu) {
    const { gl } = gpu;
    this.program = gpu.compile({ name: "The pick", vertex: vertexOf(), fragment: FRAGMENT });
    this.programs = [this.program];
    this.colour = picture(gpu, gl.RGBA8, 1, 1, gl.NEAREST);
    this.depth = picture(gpu, gl.DEPTH_COMPONENT24, 1, 1, gl.NEAREST);
    this.target = targetOf(gpu, this.colour, this.depth);
  }

  /** The `id` of the front draw at a pixel of the drawing buffer, from its bottom left; null if there is none. */
  pick({ items, width, height }: Stage, textures: Textures, x: number, y: number): Promise<number | null> {
    const { gl } = this.gpu;
    this.gpu.onto(this.target, 1, 1);
    // A viewport may start outside its target. This one puts the requested pixel on the only pixel there is.
    gl.viewport(-x, -y, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawEach(this.gpu, textures, this.program, items.filter(({ draw }) => draw.id !== undefined), ({ draw: { id = 0 } }) => {
      const code = id + 1;
      this.program.vec4("id", [(code & 255) / 255, ((code >> 8) & 255) / 255, ((code >> 16) & 255) / 255, 1]);
      return 0;
    });
    const pixel = read(gl, 0, 0, 1, 1);
    this.gpu.onto(null, width, height);
    return pixel.then((bytes) => {
      const code = bytes ? bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) : 0;
      return code === 0 ? null : code - 1;
    });
  }

  dispose(): void {
    this.gpu.gl.deleteFramebuffer(this.target);
    this.gpu.forget(this.colour);
    this.gpu.forget(this.depth);
    this.gpu.drop(this.program);
  }
}
