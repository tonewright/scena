import { ScenaError } from "../contract/error.ts";
import type { Vec3 } from "../math/vector.ts";
import { BLOCKS, UNITS } from "../glsl/units.ts";

const COMPLETION = 0x91b1; // COMPLETION_STATUS_KHR from KHR_parallel_shader_compile.

const BLOCK_NAMES = { scena_View: BLOCKS.view, scena_Material: BLOCKS.material, scena_Scene: BLOCKS.scene } as const;

const SAMPLERS: Readonly<Record<string, number>> = {
  scena_base: UNITS.base, scena_cut: UNITS.cut, scena_shadow: UNITS.shadow, scena_occlusion: UNITS.occlusion, scena_shown: UNITS.shown, scena_pose: UNITS.pose,
};

/** A shader's GLSL and the texture unit of each sampler. */
export type Source = { readonly name: string; readonly vertex: string; readonly fragment: string; readonly samplers?: Readonly<Record<string, number>>; /** The names for the compiler's source numbers, in order. */ readonly parts?: readonly string[] };

/**
 * A program that compiles in the background. It is not queried until the driver reports it is done, because a query
 * waits. A uniform set to the value it already has is not sent.
 */
export class Program {
  private readonly made: WebGLProgram;
  private shaders: WebGLShader[];
  private readonly places = new Map<string, WebGLUniformLocation | null>();
  private readonly sent = new Map<string, number | Vec3>();
  /** Why it did not compile; null if it has not failed. */
  failed: ScenaError | null = null;
  ready = false;

  constructor(private readonly gl: WebGL2RenderingContext, private readonly source: Source) {
    const made = gl.createProgram();
    if (!made) throw allocationError(gl);
    this.made = made;
    this.shaders = [];
    try {
      for (const [kind, text] of [[gl.VERTEX_SHADER, source.vertex], [gl.FRAGMENT_SHADER, source.fragment]] as const) {
        const shader = gl.createShader(kind);
        if (!shader) throw allocationError(gl);
        this.shaders.push(shader);
        gl.shaderSource(shader, text);
        gl.compileShader(shader);
        gl.attachShader(made, shader);
      }
      gl.linkProgram(made);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /** Whether the driver is done, without waiting. `aside` is whether the browser can report that. */
  done(aside: boolean): boolean {
    return this.ready || this.failed !== null || !aside || this.gl.getProgramParameter(this.made, COMPLETION) === true;
  }

  /** Wait for the driver, then set the program's block bindings and texture units. Runs once. */
  settle(): void {
    if (this.ready || this.failed) return;
    const { gl, made } = this;
    if (!gl.getProgramParameter(made, gl.LINK_STATUS)) this.failed = this.complaint();
    for (const shader of this.shaders) gl.deleteShader(shader);
    this.shaders = [];
    if (this.failed) return;
    gl.useProgram(made);
    for (const [name, unit] of Object.entries({ ...SAMPLERS, ...this.source.samplers })) gl.uniform1i(gl.getUniformLocation(made, name), unit);
    for (const [name, at] of Object.entries(BLOCK_NAMES)) {
      const block = gl.getUniformBlockIndex(made, name);
      if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(made, block, at);
    }
    this.ready = true;
  }

  use(): void {
    this.gl.useProgram(this.made);
  }

  int(name: string, value: number): void {
    if (this.fresh(name, value)) this.gl.uniform1i(this.at(name), value);
  }

  float(name: string, value: number): void {
    if (this.fresh(name, value)) this.gl.uniform1f(this.at(name), value);
  }

  ivec2(name: string, x: number, y: number): void {
    this.gl.uniform2i(this.at(name), x, y);
  }

  ivec4(name: string, x: number, y: number, z: number, w: number): void {
    this.gl.uniform4i(this.at(name), x, y, z, w);
  }

  vec2(name: string, x: number, y: number): void {
    this.gl.uniform2f(this.at(name), x, y);
  }

  vec3(name: string, x: number, y: number, z: number): void {
    const last = this.sent.get(name);
    if (typeof last === "object" && last[0] === x && last[1] === y && last[2] === z) return;
    this.gl.uniform3f(this.at(name), x, y, z);
    this.sent.set(name, [x, y, z]);
  }

  vec4(name: string, [x, y, z, w]: readonly [number, number, number, number]): void {
    this.gl.uniform4f(this.at(name), x, y, z, w);
  }

  mat3(name: string, value: Float32Array): void {
    this.gl.uniformMatrix3fv(this.at(name), false, value);
  }

  mat4(name: string, value: Float32Array): void {
    this.gl.uniformMatrix4fv(this.at(name), false, value);
  }

  dispose(): void {
    for (const shader of this.shaders) this.gl.deleteShader(shader);
    this.gl.deleteProgram(this.made);
  }

  private fresh(name: string, value: number): boolean {
    if (this.sent.get(name) === value) return false;
    this.sent.set(name, value);
    return true;
  }

  private at(name: string): WebGLUniformLocation | null {
    let place = this.places.get(name);
    if (place === undefined) this.places.set(name, (place = this.gl.getUniformLocation(this.made, name)));
    return place;
  }

  private complaint(): ScenaError {
    const { gl, made, source } = this;
    if (gl.isContextLost()) return new ScenaError("The WebGL context was lost while a shader compiled.", { code: "CONTEXT_LOST" });
    const bad = this.shaders.find((shader) => !gl.getShaderParameter(shader, gl.COMPILE_STATUS));
    const log = (bad ? gl.getShaderInfoLog(bad) : gl.getProgramInfoLog(made)) ?? "";
    const told = log.replace(/\0/g, "").trim().replace(/^(ERROR|WARNING): (\d+):(\d+):/gm, (_, kind: string, part: string, line: string) => `${kind}: ${source.parts?.[Number(part)] ?? "shader"}, line ${line}:`);
    return new ScenaError(`${source.name} does not compile.\n${told}`, { code: "SHADER_COMPILE" });
  }
}

function allocationError(gl: WebGL2RenderingContext): ScenaError {
  if (gl.isContextLost()) return new ScenaError("WebGL context lost during shader creation.", { code: "CONTEXT_LOST" });
  return new ScenaError("The GPU could not allocate a shader program.", { code: "GPU_LIMIT" });
}

/** Whether every one of `programs` can draw. Throws if one failed to compile. */
export function areAllReady(programs: readonly Program[]): boolean {
  const broken = programs.find(({ failed }) => failed);
  if (broken?.failed) throw broken.failed;
  return programs.every(({ ready }) => ready);
}
