import { ScenaError } from "../contract/error.ts";
import type { Axis, Key, KeyRun, Mesh, Space } from "../contract/mesh.ts";
import { ATTRIBUTES, BONES_A_ROW } from "../glsl/chunks.ts";
import { UNITS } from "../glsl/units.ts";
import { Shape } from "../keys/shape.ts";
import { boxOf, moved, type Box } from "../math/box.ts";
import { multiply, type Mat4 } from "../math/matrix.ts";
import { cross, scaled, type Vec3 } from "../math/vector.ts";
import type { Gpu } from "./gpu.ts";

const ALONG: Record<Axis, Vec3> = { "+x": [1, 0, 0], "-x": [-1, 0, 0], "+y": [0, 1, 0], "-y": [0, -1, 0], "+z": [0, 0, 1], "-z": [0, 0, -1] };

let changes = 0;
const stood = new Map<string, Mat4>();

/** What turns a mesh's numbers into Scena's space, Z up, facing +Y, right-handed: one matrix for all that keep alike. */
export function standing(space: Space): Mat4 {
  const alike = `${space.up} ${space.facing} ${space.hand}`;
  let stands = stood.get(alike);
  if (!stands) stood.set(alike, (stands = turned(space)));
  return stands;
}

function turned(space: Space): Mat4 {
  const [up, facing] = [ALONG[space.up], ALONG[space.facing]];
  if (up.every((n, axis) => Math.abs(n) === Math.abs(facing[axis]))) throw new ScenaError(`A mesh cannot face ${space.facing} with ${space.up} up.`);
  const side = scaled(cross(facing, up), space.hand === "left" ? -1 : 1);
  return new Float32Array([side[0], facing[0], up[0], 0, side[1], facing[1], up[1], 0, side[2], facing[2], up[2], 0, 0, 0, 0, 1]);
}

/** One mesh on the GPU: its buffers, its shape keys as they are worn, and its pose. */
export class Geometry {
  readonly space: Space;
  readonly stands: Mat4;
  /** Its box in its own numbers, and in Scena's space. */
  readonly own: Box;
  readonly box: Box;
  readonly vertices: number;
  readonly count: number;
  /** A number no other mesh or shape has had: another whenever a key, a weight or the pose moves it. */
  version = ++changes;
  private readonly gl: WebGL2RenderingContext;
  private readonly vao: WebGLVertexArrayObject;
  private readonly buffers: WebGLBuffer[] = [];
  private readonly positions: WebGLBuffer;
  private readonly normals: WebGLBuffer | null;
  private readonly tangents: WebGLBuffer | null;
  private readonly wide: boolean;
  private shape: Shape | null = null;
  private weights: ReadonlyMap<string, number> | undefined;
  private pose: Float32Array | undefined;
  private readonly skinned: boolean;
  /** What a key is laid over. Copies, or a mesh would hold every byte it came among. */
  private readonly rest: { readonly positions: Float32Array; readonly normals: Int8Array; readonly tangents: Int8Array };
  private palette: { texture: WebGLTexture; rows: number } | null = null;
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
    this.box = moved(this.stands, this.own);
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

  /** Its box at rest in Scena's space, standing at `place` in its own axes. */
  boxAt(place: Mat4 | undefined): Box {
    return place ? moved(multiply(this.stands, place), this.own) : this.box;
  }

  /** The shape keys it is reshaped by, in place of those it had. */
  keys(keys: readonly Key[]): void {
    for (const { name, vertices, deltas, facing } of keys) {
      if (deltas.length !== vertices.length * 3 || (facing && facing.length !== vertices.length * 8)) throw new ScenaError(`The key ${name} moves ${vertices.length} vertices and says how far for ${deltas.length / 3}.`);
      for (const vertex of vertices) if (vertex >= this.vertices) throw new ScenaError(`The key ${name} moves vertex ${vertex}, and the mesh ${this.name} has ${this.vertices}.`);
    }
    const back = this.shape?.at(new Map()) ?? [];
    for (const laid of back) this.lay(laid);
    if (back.length > 0) this.version = ++changes;
    this.shape = new Shape(this.rest.positions, this.rest, keys);
    this.weights = undefined;
  }

  key(name: string, run: KeyRun): void {
    if (!this.shape) throw new ScenaError(`The mesh ${this.name} has no keys.`);
    this.shape.write(name, run);
    this.weights = undefined;
  }

  /** Stand as a frame says: reshaped by `weights`, then posed; each only where it is another object than the last. */
  stand(pose: Float32Array | undefined, weights: ReadonlyMap<string, number> | undefined): void {
    if (this.shape && (weights !== this.weights || weights === undefined)) {
      const laid = this.shape.at(weights ?? new Map());
      for (const run of laid) this.lay(run);
      if (laid.length > 0) this.version = ++changes;
      this.weights = weights;
    }
    if (pose === this.pose) return;
    this.pose = pose;
    this.version = ++changes;
    this.bones = pose && this.skinned ? Math.floor(pose.length / 12) : 0;
    if (pose && this.bones > 0) this.posed(pose);
  }

  /** Bind its buffers and its pose for a draw; how many bones it is posed by. */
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
    const rows = [["positions", positions, 3], ["normals", normals, 4], ["tangents", tangents, 4], ["uvs", uvs, 2], ["uvs2", uvs2, 2], ["colours", colours, 4], ["joints", skin?.joints, 8], ["weights", skin?.weights, 8]] as const;
    for (const [what, data, each] of rows) {
      if (data?.length && data.length !== this.vertices * each) throw new ScenaError(`The mesh ${this.name} has ${Math.floor(this.vertices)} vertices and ${data.length} numbers of ${what}, ${each} a vertex.`);
    }
    if (indices.length % 3 !== 0) throw new ScenaError(`The mesh ${this.name} has ${indices.length} indices, which are not whole triangles.`);
  }

  private lay({ first, positions, facing }: { first: number; positions: Float32Array; facing?: { normals: Int8Array; tangents: Int8Array } }): void {
    const { gl } = this;
    for (const [buffer, data, each] of [[this.positions, positions, 12], [this.normals, facing?.normals, 4], [this.tangents, facing?.tangents, 4]] as const) {
      if (!buffer || !data?.length) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, first * each, data);
    }
  }

  private posed(pose: Float32Array): void {
    const { gl, gpu } = this;
    const rows = Math.ceil(this.bones / BONES_A_ROW);
    if (this.palette?.rows !== rows) {
      if (this.palette) gpu.forget(this.palette.texture);
      const texture = gl.createTexture();
      gpu.edit(texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, BONES_A_ROW * 3, rows);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      this.palette = { texture, rows };
    }
    gpu.edit(this.palette.texture);
    for (let row = 0; row < rows; row++) {
      const bones = Math.min(this.bones - row * BONES_A_ROW, BONES_A_ROW);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, bones * 3, 1, gl.RGBA, gl.FLOAT, pose, row * BONES_A_ROW * 12);
    }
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
