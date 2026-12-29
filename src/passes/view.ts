import type { Gpu } from "../gpu/gpu.ts";
import { VIEW_WORDS } from "../glsl/chunks.ts";
import { BLOCKS } from "../glsl/units.ts";
import { unit, type Vec3 } from "../math/vector.ts";
import type { Mat4 } from "../math/matrix.ts";
import type { Stage } from "./stage.ts";

/** The uniform block with a frame's values that every program reads, sent once per frame. */
export class View {
  private readonly words = new Float32Array(VIEW_WORDS);
  private readonly buffer: WebGLBuffer;

  constructor(private readonly gpu: Gpu) {
    const { gl } = gpu;
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.buffer);
    gl.bufferData(gl.UNIFORM_BUFFER, this.words.byteLength, gl.DYNAMIC_DRAW);
  }

  /** Upload the camera, lighting and available shadow and relief inputs for this frame. */
  send(
    { frame: { camera, light, show }, width, height, scale }: Stage,
    toShadow: Mat4,
    { shadowed, depth, closed, masked }: { shadowed: boolean; depth: boolean; closed: boolean; masked: boolean },
  ): void {
    const { gl } = this.gpu;
    const { words } = this;
    words.set(camera.view, 0);
    words.set(camera.projection, 16);
    words.set(toShadow, 32);
    const row = (at: number, [x, y, z]: Vec3, w: number) => words.set([x, y, z, w], 48 + at * 4);
    row(0, unit(light.key.to), shadowed ? 1 : 0);
    row(1, light.key.colour, closed ? 1 : 0);
    row(2, unit(light.fill.to), depth ? 1 : 0);
    row(3, light.fill.colour, masked ? 1 : 0);
    row(4, unit(light.back.to), 0);
    row(5, light.back.colour, 0);
    row(6, light.sky, show === undefined ? 0 : show === "unlit" ? 1 : 2);
    row(7, light.ground, typeof show === "object" ? (show.channel ?? -1) : -1);
    row(8, [width, height, scale], 0);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.buffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, words);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, BLOCKS.view, this.buffer);
  }

  dispose(): void {
    this.gpu.gl.deleteBuffer(this.buffer);
  }
}
