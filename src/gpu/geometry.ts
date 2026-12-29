import { ScenaError } from "../contract/error.ts";
import type { Key, KeyRun, Mesh, Space } from "../contract/mesh.ts";
import { standing } from "../contract/stands.ts";
import { ATTRIBUTES, BONES_A_ROW } from "../glsl/chunks.ts";
import { UNITS } from "../glsl/units.ts";
import { checkRun, Shape } from "../keys/shape.ts";
import { boxOf, moved, type Box } from "../math/box.ts";
import { multiply, type Mat4 } from "../math/matrix.ts";
import type { Gpu } from "./gpu.ts";
import { picture } from "./target.ts";

let changes = 0;

/** One mesh on the GPU: its buffers, its applied shape keys and its pose. */
export class Geometry {
  readonly space: Space;
  readonly stands: Mat4;
  /** Its box in its own space, and in Scena's. */
  readonly own: Box;
  readonly box: Box;
  readonly vertices: number;
  readonly count: number;
  /** A number unique to this mesh and shape. It changes whenever a key, a weight or the pose does. */
  version = ++changes;
  private readonly gl: WebGL2RenderingContext;
  private readonly vao: WebGLVertexArrayObject;
  private readonly buffers: WebGLBuffer[] = [];
  private readonly positions: WebGLBuffer;
  private readonly normals: WebGLBuffer | null;
  private readonly tangents: WebGLBuffer | null;
  private readonly wide: boolean;
  private shape: Shape | null = null;
  private weights: ReadonlyMap<string, number> | undefined | null = null;
  private pose: Float32Array | undefined;
  private readonly skinned: boolean;
  /** What shape keys are added to. Copied, or a mesh would keep the whole buffer it arrived in alive. */
  private readonly rest: { readonly positions: Float32Array; readonly normals: Int8Array; readonly tangents: Int8Array };
  private palette: { texture: WebGLTexture; capacity: number } | null = null;
  private bones = 0;

  constructor(private readonly gpu: Gpu, private readonly name: string, mesh: Mesh) {
    this.gl = gpu.gl;
    const { gl } = this;
    this.vertices = mesh.positions.length / 3;
    this.count = mesh.indices.length;
    this.checked(mesh);
    this.space = mesh.space;
    this.skinned = mesh.skin !== undefined;
    this.rest = { positions: mesh.positions.slice(), normals: mesh.normals?.slice() ?? new Int8Array(0), tangents: mesh.tangents?.slice() ?? new Int8Array(0) };
    this.own = mesh.box ?? boxOf(mesh.positions) ?? { min: [0, 0, 0], max: [0, 0, 0] };
    this.stands = standing(mesh.space);
    const box = moved(this.stands, this.own);
    if (!box) throw new ScenaError(`The mesh ${name} has a box that is not finite.`, { code: "INVALID_MESH" });
    this.box = box;
    this.wide = mesh.indices instanceof Uint32Array;

    this.vao = gl.createVertexArray();
    gpu.array(this.vao);
    this.positions = this.buffer(gl.ARRAY_BUFFER, mesh.positions);
    this.read(ATTRIBUTES.position, 3, gl.FLOAT);
    const bytes = (at: number, data: Int8Array | Uint8Array | undefined, kind: number) => {
      if (!data?.length) return null;
      const buffer = this.buffer(gl.ARRAY_BUFFER, data);
      this.read(at, 4, kind, true);
      return buffer;
    };
    this.normals = bytes(ATTRIBUTES.normal, mesh.normals, gl.BYTE);
    this.tangents = bytes(ATTRIBUTES.tangent, mesh.tangents, gl.BYTE);
    bytes(ATTRIBUTES.colour, mesh.colours, gl.UNSIGNED_BYTE);
    for (const [at, uvs] of [[ATTRIBUTES.uv, mesh.uvs], [ATTRIBUTES.uv2, mesh.uvs2]] as const) {
      if (!uvs?.length) continue;
      this.buffer(gl.ARRAY_BUFFER, uvs);
      this.read(at, 2, gl.FLOAT);
    }
    if (mesh.skin) {
      this.buffer(gl.ARRAY_BUFFER, mesh.skin.joints);
      for (const [half, at] of [ATTRIBUTES.joints, ATTRIBUTES.joints2].entries()) {
        gl.enableVertexAttribArray(at);
        gl.vertexAttribIPointer(at, 4, gl.UNSIGNED_SHORT, 16, half * 8);
      }
      this.buffer(gl.ARRAY_BUFFER, mesh.skin.weights);
      for (const [half, at] of [ATTRIBUTES.weights, ATTRIBUTES.weights2].entries()) this.read(at, 4, gl.UNSIGNED_BYTE, true, 8, half * 4);
    }
    this.buffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indices);
    gpu.array(null);
  }

  /** The matrix from its own space to Scena's, after `place` in its own axes. */
  standsAt(place: Mat4 | undefined): Mat4 {
    return place ? multiply(this.stands, place) : this.stands;
  }

  /** Its box at rest in Scena's space, transformed by `place`. */
  boxAt(place: Mat4 | undefined): Box {
    if (!place) return this.box;
    const box = moved(this.standsAt(place), this.own);
    if (!box) throw new ScenaError(`The mesh ${this.name} is drawn with a place that is not finite.`, { code: "INVALID_MESH" });
    return box;
  }

  /** Set its shape keys, replacing the ones it had. */
  keys(keys: readonly Key[]): void {
    for (const { name, vertices, deltas, facing } of keys) {
      checkRun(name, vertices.length, deltas, facing);
      for (const vertex of vertices) if (vertex >= this.vertices) throw new ScenaError(`The key ${name} moves vertex ${vertex}, and the mesh ${this.name} has ${this.vertices}.`, { code: "INVALID_MESH" });
    }
    const back = this.shape?.at(new Map()) ?? [];
    for (const laid of back) this.lay(laid);
    if (back.length > 0) this.version = ++changes;
    this.shape = new Shape(this.rest.positions, this.rest, keys);
    this.weights = null;
  }

  key(name: string, run: KeyRun): void {
    if (!this.shape) throw new ScenaError(`The mesh ${this.name} has no keys.`, { code: "INVALID_MESH" });
    this.shape.write(name, run);
    this.weights = null;
  }

  /**
   * Apply a frame's shape key `weights`, then its pose. Each is applied only if it is a different object from the last
   * one.
   */
  stand(pose: Float32Array | undefined, weights: ReadonlyMap<string, number> | undefined): void {
    if (this.shape && weights !== this.weights) {
      const laid = this.shape.at(weights ?? new Map());
      for (const run of laid) this.lay(run);
      if (laid.length > 0) this.version = ++changes;
      this.weights = weights;
    }
    if (pose === this.pose) return;
    const bones = pose && this.skinned ? Math.floor(pose.length / 12) : 0;
    if (pose && bones > 0) this.posed(pose, bones);
    this.bones = bones;
    this.pose = pose;
    this.version = ++changes;
  }

  /** Bind its buffers and pose for a draw. Returns how many bones the pose has. */
  bind(): number {
    this.gpu.array(this.vao);
    if (this.palette) this.gpu.bind(UNITS.pose, this.palette.texture);
    return this.bones;
  }

  draw(first: number, count: number): void {
    const { gl } = this;
    gl.drawElements(gl.TRIANGLES, count, this.wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, first * (this.wide ? 4 : 2));
  }

  dispose(): void {
    this.gpu.array(null);
    for (const buffer of this.buffers) this.gl.deleteBuffer(buffer);
    this.gl.deleteVertexArray(this.vao);
    if (this.palette) this.gpu.forget(this.palette.texture);
  }

  private checked({ positions, normals, tangents, uvs, uvs2, colours, skin, indices }: Mesh): void {
    if (!Number.isInteger(this.vertices)) throw new ScenaError(`The mesh ${this.name} has ${positions.length} numbers of positions, which needs 3 per vertex.`, { code: "INVALID_MESH" });
    const rows = [["normals", normals, 4], ["tangents", tangents, 4], ["uvs", uvs, 2], ["uvs2", uvs2, 2], ["colours", colours, 4], ["joints", skin?.joints, 8], ["weights", skin?.weights, 8]] as const;
    for (const [what, data, each] of rows) {
      if (data?.length && data.length !== this.vertices * each) throw new ScenaError(`The mesh ${this.name} has ${this.vertices} vertices and ${data.length} numbers of ${what}, which needs ${each} per vertex.`, { code: "INVALID_MESH" });
    }
    if (indices.length % 3 !== 0) throw new ScenaError(`The mesh ${this.name} has ${indices.length} indices, which are not whole triangles.`, { code: "INVALID_MESH" });
    let last = -1;
    for (let i = 0; i < indices.length; i++) if (indices[i] > last) last = indices[i];
    if (last >= this.vertices) throw new ScenaError(`The mesh ${this.name} has ${this.vertices} vertices, and its indices refer to vertex ${last}.`, { code: "INVALID_MESH" });
  }

  private lay({ first, positions, facing }: { first: number; positions: Float32Array; facing?: { normals: Int8Array; tangents: Int8Array } }): void {
    const { gl } = this;
    for (const [buffer, data, each] of [[this.positions, positions, 12], [this.normals, facing?.normals, 4], [this.tangents, facing?.tangents, 4]] as const) {
      if (!buffer || !data?.length) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, first * each, data);
    }
  }

  private posed(pose: Float32Array, bones: number): void {
    const { gl, gpu } = this;
    const full = Math.floor(bones / BONES_A_ROW);
    const tail = bones % BONES_A_ROW;
    if (!this.palette || this.palette.capacity < bones) {
      const capacity = Math.max(bones, (this.palette?.capacity ?? 0) * 2);
      const width = Math.min(BONES_A_ROW, capacity);
      const rows = Math.min(gpu.side, Math.ceil(capacity / BONES_A_ROW));
      if (bones > rows * width) throw new ScenaError("The pose exceeds the GPU texture limit.", { code: "GPU_LIMIT" });
      const texture = picture(gpu, gl.RGBA32F, width * 3, rows, gl.NEAREST);
      if (this.palette) gpu.forget(this.palette.texture);
      this.palette = { texture, capacity: width * rows };
    }
    gpu.edit(this.palette.texture);
    // Each bone occupies three RGBA texels. Never pad or copy the final partial row.
    if (full) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, BONES_A_ROW * 3, full, gl.RGBA, gl.FLOAT, pose);
    if (tail) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, full, tail * 3, 1, gl.RGBA, gl.FLOAT, pose, full * BONES_A_ROW * 12);
  }

  private buffer(kind: number, data: ArrayBufferView): WebGLBuffer {
    const { gl } = this;
    const buffer = gl.createBuffer();
    this.buffers.push(buffer);
    gl.bindBuffer(kind, buffer);
    gl.bufferData(kind, data, gl.STATIC_DRAW);
    return buffer;
  }

  private read(at: number, size: number, kind: number, whole = false, stride = 0, offset = 0): void {
    this.gl.enableVertexAttribArray(at);
    this.gl.vertexAttribPointer(at, size, kind, whole, stride, offset);
  }
}
