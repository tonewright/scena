import { covering, type Gpu } from "../gpu/gpu.ts";
import type { Program } from "../gpu/program.ts";
import { HEAD } from "../glsl/chunks.ts";
import { UNITS } from "../glsl/units.ts";
import type { MarksData, MarksShown } from "./sheet.ts";
import { PLACE } from "./shaders.ts";

const VERTEX = `${HEAD}
layout(location = 0) in vec2 uv;
layout(location = 1) in vec3 colour;
uniform vec2 size;
uniform vec2 canvas;
uniform vec2 centre;
uniform float scale;
out vec3 tinted;

void main() {
  vec2 at = (uv * size - centre) / (scale * canvas);
  gl_Position = vec4(at.x * 2.0, -at.y * 2.0, 0.0, 1.0);
  tinted = colour;
}`;

const FRAGMENT = `${HEAD}
in vec3 tinted;
uniform float alpha;
out vec4 drawn;

void main() {
  drawn = vec4(tinted * alpha, alpha);
}`;

const SHARED = `${HEAD}
${PLACE}
uniform highp usampler2D shared_by;
uniform vec2 size;
out vec4 drawn;

void main() {
  vec2 at = place() / size;
  if (any(lessThan(at, vec2(0.0))) || any(greaterThanEqual(at, vec2(1.0)))) discard;
  uint places = texelFetch(shared_by, ivec2(at * vec2(textureSize(shared_by, 0))), 0).r;
  if (places < 2u || fract((gl_FragCoord.x + gl_FragCoord.y) / 8.0) < 0.5) discard;
  drawn = vec4(1.0, 0.82, 0.1, 1.0) * 0.8;
}`;

const WORDS = 5;
const MESH = [0.85, 0.85, 0.85] as const;

type Lines = { readonly array: WebGLVertexArrayObject; readonly buffer: WebGLBuffer; readonly count: number };

/** The uniforms that place a sheet on the canvas. */
export type Placing = { readonly size: readonly [number, number]; readonly canvas: readonly [number, number]; readonly centre: readonly [number, number]; readonly scale: number };

/** Set the uniforms that place the sheet in `program`. */
export function placed(program: Program, { size, canvas, centre, scale }: Placing): void {
  program.vec2("size", ...size);
  program.vec2("canvas", ...canvas);
  program.vec2("centre", ...centre);
  program.float("scale", scale);
}

/** Draws how a mesh lies on a sheet, over the sheet. */
export class Marks {
  readonly programs: readonly [lines: Program, shared: Program];
  private mesh: Lines | null = null;
  private seams: Lines | null = null;
  private shared: WebGLTexture | null = null;

  constructor(private readonly gpu: Gpu) {
    this.programs = [gpu.compile({ name: "The marks", vertex: VERTEX, fragment: FRAGMENT }), gpu.compile(covering("The shared texels", SHARED, { shared_by: UNITS.own + 3 }))];
  }

  /** Replace the marks with `data`; null for none. */
  hold(data: MarksData | null): void {
    this.release();
    if (!data) return;
    const { gl } = this.gpu;
    this.mesh = this.lines(data.edges, data.edges.length / 2, () => MESH);
    this.seams = this.lines(data.seams, 4, hueOf);
    this.shared = gl.createTexture();
    this.gpu.edit(this.shared);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8UI, data.width, data.height);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, data.width, data.height, gl.RED_INTEGER, gl.UNSIGNED_BYTE, data.shared);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }

  draw(shown: MarksShown, at: Placing): void {
    const { gl } = this.gpu;
    const [lines, shared] = this.programs;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (shown.shared && this.shared) {
      this.gpu.bind(UNITS.own + 3, this.shared);
      this.gpu.use(shared);
      placed(shared, at);
      this.gpu.cover(shared);
    }
    gl.disable(gl.DEPTH_TEST);
    this.gpu.use(lines);
    placed(lines, at);
    for (const [on, held, alpha] of [[shown.mesh, this.mesh, 0.35], [shown.seams, this.seams, 1]] as const) {
      if (!on || !held) continue;
      lines.float("alpha", alpha);
      this.gpu.array(held.array);
      gl.drawArrays(gl.LINES, 0, held.count);
    }
    this.gpu.array(null);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
  }

  dispose(): void {
    this.release();
    for (const program of this.programs) this.gpu.drop(program);
  }

  /** `colour` returns the colour of each group of `alike` line ends. */
  private lines(uvs: Float32Array, alike: number, colour: (run: number) => readonly [number, number, number]): Lines | null {
    const count = uvs.length / 2;
    if (count === 0) return null;
    const { gl } = this.gpu;
    const words = new Float32Array(count * WORDS);
    for (let run = 0, end = 0; end < count; run++) {
      const [r, g, b] = colour(run);
      for (const last = Math.min(end + alike, count); end < last; end++) {
        const at = end * WORDS;
        words[at] = uvs[end * 2];
        words[at + 1] = uvs[end * 2 + 1];
        words[at + 2] = r;
        words[at + 3] = g;
        words[at + 4] = b;
      }
    }
    const array = gl.createVertexArray();
    const buffer = gl.createBuffer();
    this.gpu.array(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, words, gl.STATIC_DRAW);
    for (const [at, size, from] of [[0, 2, 0], [1, 3, 2]] as const) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, WORDS * 4, from * 4);
    }
    this.gpu.array(null);
    return { array, buffer, count };
  }

  private release(): void {
    const { gl } = this.gpu;
    this.gpu.array(null);
    for (const held of [this.mesh, this.seams]) {
      if (!held) continue;
      gl.deleteVertexArray(held.array);
      gl.deleteBuffer(held.buffer);
    }
    if (this.shared) this.gpu.forget(this.shared);
    this.mesh = this.seams = this.shared = null;
  }
}

/** A seam's colour: the same at both its places, and different from its neighbours'. */
function hueOf(seam: number): [number, number, number] {
  const hue = (seam * 0.618034) % 1;
  const channel = (off: number) => Math.min(1, Math.max(0, Math.abs(((hue + off) % 1) * 6 - 3) - 1));
  return [channel(0), channel(2 / 3), channel(1 / 3)];
}
