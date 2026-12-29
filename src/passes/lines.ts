import { ScenaError } from "../contract/error.ts";
import type { Lines } from "../contract/frame.ts";
import type { Geometry } from "../gpu/geometry.ts";
import type { Gpu } from "../gpu/gpu.ts";
import type { Program } from "../gpu/program.ts";
import { Kept } from "../gpu/kept.ts";
import { HEAD, VIEW } from "../glsl/chunks.ts";
import { multiply } from "../math/matrix.ts";
import type { Pass } from "./pass.ts";
import type { Stage } from "./stage.ts";

/** Words per instance: its two ends, its colour, its width, and its kind: a line, a dashed line, a dot or a ring. */
const WORDS = 9;

const VERTEX = `${HEAD}${VIEW}
layout(location = 0) in vec3 a;
layout(location = 1) in vec3 b;
layout(location = 2) in vec4 colour;
layout(location = 3) in vec2 style;
uniform mat4 eyes;

out vec4 tinted;
out vec2 local;
out float along;
flat out int kind;

void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec4 from = scena_projection * eyes * vec4(a, 1.0);
  vec4 to = scena_projection * eyes * vec4(b, 1.0);
  float wide = style.x * scena_size.z;
  kind = int(style.y);
  tinted = colour;
  along = 0.0;
  local = corner * 2.0 - 1.0;
  if (kind >= 2) {
    gl_Position = vec4(from.xy + local * wide / scena_size.xy * from.w, from.zw);
    return;
  }
  vec2 way = (to.xy / to.w - from.xy / from.w) * 0.5 * scena_size.xy;
  float far = max(length(way), 1e-4);
  vec4 at = mix(from, to, corner.x);
  at.xy += vec2(-way.y, way.x) / far * local.y * wide / scena_size.xy * at.w;
  along = corner.x * far / scena_size.z;
  gl_Position = at;
}`;

const FRAGMENT = `${HEAD}
in vec4 tinted;
in vec2 local;
in float along;
flat in int kind;
out vec4 drawn;

void main() {
  if (kind == 1 && mod(along, 9.0) > 5.0) discard;
  float out_from = length(local);
  if (kind >= 2 && (out_from > 1.0 || (kind == 3 && out_from < 0.62))) discard;
  drawn = vec4(tinted.rgb * tinted.a, tinted.a);
}`;

/** Draws lines and dots over the finished picture, one quad each, never hidden by a mesh. */
export class LineSets implements Pass {
  readonly programs: readonly Program[];
  private readonly program: Program;
  private readonly held: Kept<Lines, { array: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number }>;

  constructor(private readonly gpu: Gpu) {
    const { gl } = gpu;
    this.program = gpu.compile({ name: "The lines", vertex: VERTEX, fragment: FRAGMENT });
    this.programs = [this.program];
    this.held = new Kept((lines) => {
      const words = laid(lines);
      const array = gl.createVertexArray();
      const buffer = gl.createBuffer();
      gpu.array(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, words, gl.STATIC_DRAW);
      for (const [at, size, kind, from] of [[0, 3, gl.FLOAT, 0], [1, 3, gl.FLOAT, 3], [2, 4, gl.UNSIGNED_BYTE, 6], [3, 2, gl.FLOAT, 7]] as const) {
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, size, kind, true, WORDS * 4, from * 4);
        gl.vertexAttribDivisor(at, 1);
      }
      return { array, buffer, count: words.length / WORDS };
    }, ({ array, buffer }) => {
      gpu.array(null);
      gl.deleteVertexArray(array);
      gl.deleteBuffer(buffer);
    });
  }

  draw({ frame }: Stage, meshes: ReadonlyMap<string, Geometry>): void {
    const { gl } = this.gpu;
    for (const lines of frame.over ?? []) {
      const geometry = meshes.get(lines.mesh);
      if (lines.kind !== "lines" || !geometry) continue;
      const { array, count } = this.held.get(lines);
      if (count === 0) continue;
      this.gpu.use(this.program);
      this.program.mat4("eyes", multiply(frame.camera.view, geometry.standsAt(lines.place)));
      this.gpu.array(array);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
    }
    this.held.sweep();
  }

  dispose(): void {
    this.held.clear();
    this.gpu.drop(this.program);
  }
}

function laid({ mesh, ends, colours, widths, dashed, dots }: Lines): Float32Array {
  const lines = widths.length;
  const rows = [["ends", ends, lines, 6], ["colours", colours, lines, 4], ["dashed", dashed, lines, 1], ["dots.at", dots?.at, dots?.sizes.length ?? 0, 3], ["dots.colours", dots?.colours, dots?.sizes.length ?? 0, 4], ["dots.hollow", dots?.hollow, dots?.sizes.length ?? 0, 1]] as const;
  for (const [what, data, of, each] of rows) {
    if (data && data.length < of * each) throw new ScenaError(`The overlay on ${mesh} has ${of} ${what.startsWith("dots") ? "dots" : "lines"} and ${data.length} numbers of ${what}, which needs ${each} for each.`, { code: "INVALID_OVERLAY" });
  }
  const count = lines + (dots?.sizes.length ?? 0);
  const words = new Float32Array(count * WORDS);
  const bytes = new Uint8Array(words.buffer);
  for (let i = 0; i < count; i++) {
    const [at, dot] = i < lines ? [i, null] : [i - lines, dots!];
    words.set(dot ? dot.at.subarray(at * 3, at * 3 + 3) : ends.subarray(at * 6, at * 6 + 6), i * WORDS);
    bytes.set((dot?.colours ?? colours).subarray(at * 4, at * 4 + 4), (i * WORDS + 6) * 4);
    words[i * WORDS + 7] = (dot?.sizes ?? widths)[at];
    words[i * WORDS + 8] = dot ? (dot.hollow?.[at] ? 3 : 2) : dashed?.[at] ? 1 : 0;
  }
  return words;
}
