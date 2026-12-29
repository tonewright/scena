import { ScenaError } from "../contract/error.ts";
import { ATTRIBUTES, TRIANGLE } from "../glsl/chunks.ts";
import { UNITS } from "../glsl/units.ts";
import { Program, type Source } from "./program.ts";

/**
 * A WebGL2 context, with a record of what is bound so that nothing is bound twice. All drawing goes through one of
 * these; a binding made directly on the context makes the record wrong.
 */
export class Gpu {
  /** Samples per pixel of a multisampled target, 4 at most. More makes no visible difference to edges. */
  readonly samples: number;
  readonly anisotropy: number;
  /** The largest width or height of a texture. */
  readonly side: number;
  /** The alignment of an offset into a uniform buffer, in bytes. */
  readonly alignment: number;
  /** The most bytes one uniform block may have. */
  readonly block: number;
  private readonly aside: boolean;
  private readonly bound: (WebGLTexture | null | undefined)[] = [];
  private readonly compiling = new Set<Program>();
  private vao: WebGLVertexArrayObject | null = null;
  private program: Program | null = null;
  private front = 0;
  private readonly empty: WebGLVertexArrayObject;

  constructor(readonly gl: WebGL2RenderingContext) {
    if (!gl.getExtension("EXT_color_buffer_float")) throw new ScenaError("This GPU cannot draw into float buffers, which Scena needs.", { code: "GPU_LIMIT" });
    // Enabling this extension lets a driver compile on its own threads.
    this.aside = gl.getExtension("KHR_parallel_shader_compile") !== null;
    // By format, because float colour may allow fewer samples than `MAX_SAMPLES`.
    const most = [gl.RGBA16F, gl.DEPTH_COMPONENT24].map((format) => Math.max(0, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) as Int32Array | null ?? [])));
    this.samples = Math.min(...most, 4);
    const slanted = gl.getExtension("EXT_texture_filter_anisotropic");
    this.anisotropy = slanted ? Math.min(16, gl.getParameter(slanted.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number) : 1;
    this.side = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.alignment = gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) as number;
    this.block = gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE) as number;
    this.empty = gl.createVertexArray();
    // Default attribute values for a mesh without that attribute: white for the colour, and integers for the bones.
    // Without the integers every draw is an INVALID_OPERATION.
    gl.vertexAttrib4f(ATTRIBUTES.colour, 1, 1, 1, 1);
    for (const at of [ATTRIBUTES.normal, ATTRIBUTES.uv, ATTRIBUTES.uv2, ATTRIBUTES.tangent, ATTRIBUTES.weights, ATTRIBUTES.weights2]) gl.vertexAttrib4f(at, 0, 0, 0, 0);
    for (const at of [ATTRIBUTES.joints, ATTRIBUTES.joints2]) gl.vertexAttribI4ui(at, 0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
  }

  /** Start compiling a program. */
  compile(source: Source): Program {
    const program = new Program(this.gl, source);
    this.compiling.add(program);
    return program;
  }

  /**
   * Finish every program the driver has compiled, or one at a time if the browser cannot report that. Returns whether
   * any is still compiling.
   */
  settle(): boolean {
    for (const program of this.compiling) {
      if (!program.done(this.aside)) continue;
      program.settle();
      this.program = null;
      this.compiling.delete(program);
      if (!this.aside) break;
    }
    return this.compiling.size > 0;
  }

  /** Remove a program, compiled or not. */
  drop(program: Program): void {
    this.compiling.delete(program);
    if (this.program === program) this.program = null;
    program.dispose();
  }

  use(program: Program): void {
    if (this.program === program) return;
    program.use();
    this.program = program;
  }

  bind(unit: number, texture: WebGLTexture | null): void {
    if (this.bound[unit] === texture) return;
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
    this.bound[unit] = texture;
  }

  /** Bind a texture for writing, to a unit no pass reads. */
  edit(texture: WebGLTexture | null): void {
    this.bind(UNITS.spare, texture);
    this.gl.activeTexture(this.gl.TEXTURE0 + UNITS.spare);
  }

  /** Delete a texture and any binding of it. */
  forget(texture: WebGLTexture): void {
    this.bound.forEach((one, unit) => {
      if (one === texture) this.bound[unit] = null;
    });
    this.gl.deleteTexture(texture);
  }

  array(vao: WebGLVertexArrayObject | null): void {
    if (this.vao === vao) return;
    this.gl.bindVertexArray(vao);
    this.vao = vao;
  }

  /** Set which winding is the front face. */
  facing(winding: number): void {
    if (this.front !== winding) this.gl.frontFace(winding);
    this.front = winding;
  }

  /** Draw to `target` from now on, or to the canvas. */
  onto(target: WebGLFramebuffer | null, width: number, height: number): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, target);
    this.gl.viewport(0, 0, width, height);
  }

  /** Draw over the whole target with `program`, made with `TRIANGLE`. Depth is not touched. */
  cover(program: Program): void {
    const gl = this.gl;
    this.use(program);
    this.array(this.empty);
    gl.disable(gl.DEPTH_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
  }

  dispose(): void {
    this.array(null);
    this.gl.deleteVertexArray(this.empty);
  }
}

/** A program that draws over the whole target, from its fragment shader. */
export function covering(name: string, fragment: string, samplers: Readonly<Record<string, number>>): Source {
  return { name, vertex: TRIANGLE, fragment, samplers };
}
