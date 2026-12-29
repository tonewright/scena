import type { Gpu } from "../gpu/gpu.ts";
import type { Program } from "../gpu/program.ts";
import { picture, targetOf } from "../gpu/target.ts";
import type { Textures } from "../gpu/textures.ts";
import { COVERAGE, HEAD, vertexOf } from "../glsl/chunks.ts";
import { UNITS } from "../glsl/units.ts";
import { multiply, type Mat4 } from "../math/matrix.ts";
import { cross, dot, plus, scaled, unit, type Vec3 } from "../math/vector.ts";
import type { Pass } from "./pass.ts";
import { drawEach, type Stage } from "./stage.ts";

const SIDE = 2048;

const FRAGMENT = `${HEAD}
in vec2 scena_uv;
${COVERAGE}

void main() {
  if (scena_covered(scena_uv) < 0.5) discard;
}`;

/** The key light's shadow map. */
export class Shadow implements Pass {
  readonly programs: readonly Program[];
  private readonly program: Program;
  private map: { readonly depth: WebGLTexture; readonly target: WebGLFramebuffer } | null = null;

  constructor(private readonly gpu: Gpu) {
    this.program = gpu.compile({ name: "The shadow", vertex: vertexOf("gl_Position = scena_to_shadow * vec4(scena_eye, 1.0);"), fragment: FRAGMENT });
    this.programs = [this.program];
  }

  draw({ items }: Stage, textures: Textures): void {
    const { gl } = this.gpu;
    this.map ??= this.made();
    this.gpu.onto(this.map.target, SIDE, SIDE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);
    drawEach(this.gpu, textures, this.program, items.filter(({ draw }) => draw.shadow !== false));
    gl.disable(gl.CULL_FACE);
  }

  /** Bind the shadow map to the unit shadings read it from. */
  bind(): void {
    if (this.map) this.gpu.bind(UNITS.shadow, this.map.depth);
  }

  /** Free the map. It must be drawn again before a frame reads it. */
  release(): void {
    if (!this.map) return;
    this.gpu.gl.deleteFramebuffer(this.map.target);
    this.gpu.forget(this.map.depth);
    this.map = null;
  }

  dispose(): void {
    this.release();
    this.gpu.drop(this.program);
  }

  private made(): NonNullable<Shadow["map"]> {
    const { gpu } = this;
    const { gl } = gpu;
    const depth = picture(gpu, gl.DEPTH_COMPONENT24, SIDE, SIDE, gl.LINEAR);
    gpu.edit(depth);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    return { depth, target: targetOf(gpu, null, depth) };
  }
}

/** The matrix from camera space to a light's space, looking along `from` with the whole sphere in view. */
export function toShadow(centre: Vec3, radius: number, from: Vec3): Mat4 {
  const direction = unit(from);
  const ahead = scaled(direction, -1);
  // Rotate the camera's right axis along the shortest arc from +Z to the light.
  // Switching reference axes as the light passes overhead rotates the texel grid in one frame.
  const [x, y, z] = direction;
  const span = Math.hypot(x, y);
  const turn = span > 0 ? (1 - z) * (x / span) : 0;
  const right: Vec3 = span > 0 ? [1 - turn * (x / span), -turn * (y / span), -x] : [1, 0, 0];
  const up = cross(right, ahead);
  const reach = Math.max(radius, 1e-6);
  const at = plus(centre, scaled(ahead, -2 * reach));
  const view = new Float32Array([right[0], up[0], -ahead[0], 0, right[1], up[1], -ahead[1], 0, right[2], up[2], -ahead[2], 0, -dot(right, at), -dot(up, at), dot(ahead, at), 1]);
  // An orthographic projection, from the light to twice the sphere's radius beyond it.
  const flat = new Float32Array([1 / reach, 0, 0, 0, 0, 1 / reach, 0, 0, 0, 0, -2 / (4 * reach), 0, 0, 0, -1, 1]);
  return multiply(flat, view);
}
