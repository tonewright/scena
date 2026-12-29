import type { Outline } from "../contract/frame.ts";
import { covering, type Gpu } from "../gpu/gpu.ts";
import type { Program } from "../gpu/program.ts";
import { picture, targetOf } from "../gpu/target.ts";
import type { Textures } from "../gpu/textures.ts";
import { COVERAGE, HEAD, NORMAL, VIEW, WORN, vertexOf } from "../glsl/chunks.ts";
import { EYE_Z, TAGS } from "../glsl/screen.ts";
import { UNITS } from "../glsl/units.ts";
import type { Pass } from "./pass.ts";
import { drawEach, type Item, type Stage } from "./stage.ts";

const FACING = `${HEAD}${TAGS}
in vec3 scena_eye;
in vec3 scena_facing;
in vec2 scena_uv;
${COVERAGE}
${NORMAL}
layout(location = 0) out vec4 faced;
layout(location = 1) out float marked;

void main() {
  vec3 normal = scena_normal();
  if (scena_covered(scena_uv) < 0.5) discard;
  // Keep the non-caster marker clear of the coverage and caster cutoffs after RGBA8 quantisation.
  bool front = (scena_worn & ${WORN.foreground}) != 0;
  bool casts = (scena_worn & ${WORN.nonCaster}) == 0;
  float tag = casts ? (front ? scena_front : 1.0) : (front ? scena_quiet_front : 0.625);
  faced = vec4(normal * 0.5 + 0.5, tag);
  marked = (scena_worn & ${WORN.detail}) != 0 ? 1.0 : 0.0;
}`;

const READ = `${HEAD}${VIEW}${EYE_Z}
in vec2 uv;
uniform sampler2D normals;
uniform sampler2D depths;

// Reads inside the occlusion loop can diverge across neighbouring pixels. Both textures have one level.
float far(vec2 at) {
  return scena_eye_z(textureLod(depths, at, 0.0).r);
}

vec3 eye_at(vec2 at, float z) {
  return scena_eye_at(at * 2.0 - 1.0, z);
}

vec4 facing(vec2 at) {
  vec4 n = textureLod(normals, at, 0.0);
  return vec4(n.xyz * 2.0 - 1.0, n.w);
}`;

const CLOSED = `${READ}${TAGS}
uniform sampler2D details;
uniform int layered;
out vec4 closed;

const int TAPS = 12;
// The sampling radius, as a share of the picture.
const float SPREAD = 0.07;
// How far a neighbour must rise above the pixel's own plane. Without this a flat surface would occlude itself.
const float LEAST = 0.05;

void main() {
  // Reconstruct from the pixel centre, independent of the full-screen triangle's interpolation.
  vec2 pixel = gl_FragCoord.xy / scena_size.xy;
  vec4 here = facing(pixel);
  closed = vec4(0.0);
  if (here.w < 0.5) return;
  vec3 n = normalize(here.xyz);
  float z = far(pixel);
  vec3 p = eye_at(pixel, z);
  float reach = 2.0 * SPREAD * -z / scena_projection[1].y;
  // Keep eight guard bits beyond the eight-bit result. The sum of twelve fixed-point taps
  // is exact in a highp float even if the driver reassociates the additions.
  const float grid = 65536.0;
  float sum = 0.0;
  for (int i = 0; i < TAPS; i++) {
    const float golden_angle = 2.39996; // Radians between successive samples.
    float turn = float(i) * golden_angle;
    vec2 at = pixel + vec2(cos(turn), sin(turn)) * sqrt((float(i) + 0.5) / float(TAPS)) * SPREAD;
    if (facing(at).w < 0.5) continue;
    vec3 d = eye_at(at, far(at)) - p;
    float away = length(d);
    if (away <= 1e-6) continue;
    float tap = max(dot(n, d / away) - LEAST, 0.0) * (1.0 - smoothstep(reach, reach * 2.0, away));
    sum += round(grid * tap) / grid;
  }
  float detail = layered != 0 ? texelFetch(details, ivec2(gl_FragCoord.xy), 0).r : 0.0;
  // Filtering a shared tag would confuse a partially covered detail with a visible one.
  bool covered = scena_marked(here.w);
  closed = vec4(sum / float(TAPS), here.w, covered ? detail : 0.0, covered ? 0.0 : detail);
}`;

const INK = `${READ}
uniform sampler2D closed;
uniform vec4 line;
layout(location = 1) out vec4 ink;

const float BREAK = 0.012;
const float FOLD = 0.35;

// Compare in eye space before filtering. Averaging depth would invent a surface across a gap.
vec4 sample_at(vec2 at) {
  vec4 n = facing(at);
  if (n.w < 0.5) return vec4(0.0);
  return vec4(normalize(n.xyz), far(at));
}

float crease(vec4 a, vec4 mid, vec4 b, float span) {
  if (max(max(a.w, b.w), mid.w) >= 0.0) return 0.0;
  float bend = 2.0 - dot(mid.xyz, a.xyz + b.xyz);
  float curve = abs(a.w + b.w - 2.0 * mid.w);
  float gap = smoothstep(2.5, 9.0, curve / (-mid.w * span));
  return max(gap, smoothstep(0.22, 0.9, bend));
}

float stroke(vec4 mid, vec2 dx, vec2 dy) {
  vec2 span = 2.0 * vec2(dx.x, dy.y) / vec2(scena_projection[0].x, scena_projection[1].y);
  vec4 l = sample_at(uv - dx), r = sample_at(uv + dx);
  vec4 b = sample_at(uv - dy), t = sample_at(uv + dy);
  vec4 lb = sample_at(uv - dx - dy), rb = sample_at(uv + dx - dy);
  vec4 lt = sample_at(uv - dx + dy), rt = sample_at(uv + dx + dy);
  float centre = crease(l, mid, r, span.x) + crease(b, mid, t, span.y);
  float across = crease(lb, b, rb, span.x) + crease(lt, t, rt, span.x)
               + crease(sample_at(uv - 2.0 * dx), l, mid, span.x)
               + crease(mid, r, sample_at(uv + 2.0 * dx), span.x);
  float along = crease(lb, l, lt, span.y) + crease(rb, r, rt, span.y)
              + crease(sample_at(uv - 2.0 * dy), b, mid, span.y)
              + crease(mid, t, sample_at(uv + 2.0 * dy), span.y);
  return min(0.46, 0.12 * centre + 0.042 * (across + along));
}

void main() {
  vec4 here = facing(uv);
  if (here.w < 0.5) discard;
  vec3 n = normalize(here.xyz);
  float z = far(uv);
  vec2 dx = vec2(1.0 / scena_size.x, 0.0), dy = vec2(0.0, 1.0 / scena_size.y);
  if (line.a < 0.5) {
    float edge = stroke(vec4(n, z), dx, dy);
    float much = min(1.0, texture(closed, uv).r * 0.35 + edge);
    ink = vec4(line.rgb * much, much);
    return;
  }
  vec4 left = facing(uv - dx), right = facing(uv + dx), below = facing(uv - dy), above = facing(uv + dy);
  float edge = 0.0;
  if (min(min(left.w, right.w), min(below.w, above.w)) >= 0.5) {
    float curve = abs(far(uv - dx) + far(uv + dx) - 2.0 * z) + abs(far(uv - dy) + far(uv + dy) - 2.0 * z);
    float bend = 4.0 - dot(n, normalize(left.xyz)) - dot(n, normalize(right.xyz)) - dot(n, normalize(below.xyz)) - dot(n, normalize(above.xyz));
    edge = max(smoothstep(BREAK, BREAK * 3.0, curve / -z), smoothstep(FOLD, FOLD * 3.0, bend));
  }
  float much = clamp(texture(closed, uv).r * 0.45 + edge * 0.85, 0.0, 1.0);
  ink = vec4(line.rgb * much, much);
}`;

const READS = { normals: UNITS.own, depths: UNITS.own + 1, details: UNITS.own + 2, closed: UNITS.occlusion };

type Buffers = { masked: boolean; width: number; height: number; textures: WebGLTexture[]; faced: WebGLFramebuffer; shut: WebGLFramebuffer };

/** Draws normals and depth, and from them the ambient occlusion and the inner lines. */
export class Relief implements Pass {
  readonly programs: readonly Program[];
  private readonly faces: Program;
  private readonly closes: Program;
  private readonly inks: Program;
  private buffers: Buffers | null = null;

  constructor(private readonly gpu: Gpu) {
    this.faces = gpu.compile({ name: "The relief", vertex: vertexOf(), fragment: FACING });
    this.closes = gpu.compile(covering("The occlusion", CLOSED, READS));
    this.inks = gpu.compile(covering("The inner lines", INK, READS));
    this.programs = [this.faces, this.closes, this.inks];
  }

  /** Draw normals and depth for screen queries and occlusion. */
  draw(stage: Stage, textures: Textures, masked: boolean, layers: boolean): void {
    const { gpu } = this;
    const { gl } = gpu;
    const { width, height } = stage;
    const { faced } = this.sized(width, height, masked, layers);
    gpu.onto(faced, width, height);
    if (layers) gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const flags = ({ draw }: Item) => (draw.shadow === false ? WORN.nonCaster : 0)
      | (draw.material.screen === "foreground" ? WORN.foreground : draw.material.screen === "detail" ? WORN.detail : 0);
    if (!layers) return drawEach(gpu, textures, this.faces, stage.items, flags);
    const back: Item[] = [], front: Item[] = [];
    for (const item of stage.items) (item.draw.material.screen === "foreground" ? front : back).push(item);
    drawEach(gpu, textures, this.faces, back, flags);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    drawEach(gpu, textures, this.faces, front, flags);
  }

  /** Compute occlusion once the normals and depth are ready. */
  close(): void {
    if (!this.buffers) return;
    const { gpu } = this;
    const { shut, width, height } = this.buffers;
    gpu.onto(shut, width, height);
    this.bind();
    const details = this.buffers.textures[3];
    gpu.bind(READS.details, details ?? this.buffers.textures[0]);
    gpu.use(this.closes);
    this.closes.int("layered", details ? 1 : 0);
    gpu.cover(this.closes);
  }

  /** Draw the inner lines over the bound target. */
  ink({ colour: [r, g, b], inside }: Outline): void {
    const { gl } = this.gpu;
    this.bind();
    this.gpu.use(this.inks);
    this.inks.vec4("line", [r, g, b, inside === "soft" ? 0 : 1]);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    this.gpu.cover(this.inks);
    gl.disable(gl.BLEND);
  }

  /** The caster mask travels with occlusion when present, otherwise with normals. */
  bindForSurface(depth: boolean, closed: boolean): void {
    if (!this.buffers) return;
    const [normals, depths, occlusion] = this.buffers.textures;
    if (depth) this.gpu.bind(UNITS.shown, depths);
    this.gpu.bind(UNITS.occlusion, closed ? occlusion : normals);
  }

  /** Free the buffers. They must be drawn again before the next picture. */
  release(): void {
    if (!this.buffers) return;
    this.gpu.gl.deleteFramebuffer(this.buffers.faced);
    this.gpu.gl.deleteFramebuffer(this.buffers.shut);
    for (const texture of this.buffers.textures) this.gpu.forget(texture);
    this.buffers = null;
  }

  dispose(): void {
    this.release();
    for (const program of this.programs) this.gpu.drop(program);
  }

  private bind(): void {
    if (!this.buffers) return;
    this.gpu.bind(READS.normals, this.buffers.textures[0]);
    this.gpu.bind(READS.depths, this.buffers.textures[1]);
    this.gpu.bind(READS.closed, this.buffers.textures[2]);
  }

  private sized(width: number, height: number, masked: boolean, layers: boolean): Buffers {
    if (this.buffers?.width === width && this.buffers.height === height && (!masked || this.buffers.masked) && layers === (this.buffers.textures.length === 4)) return this.buffers;
    this.release();
    const { gpu } = this;
    const { gl } = gpu;
    const normals = picture(gpu, gl.RGBA8, width, height, gl.NEAREST);
    const depths = picture(gpu, gl.DEPTH_COMPONENT24, width, height, gl.NEAREST);
    const format = layers ? gl.RGBA8 : masked ? gl.RG8 : gl.R8;
    const closed = picture(gpu, format, width, height, layers ? gl.LINEAR : gl.NEAREST);
    const textures = [normals, depths, closed];
    const faced = targetOf(gpu, normals, depths);
    if (layers) {
      const details = picture(gpu, gl.R8, width, height, gl.NEAREST);
      textures.push(details);
      gl.bindFramebuffer(gl.FRAMEBUFFER, faced);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, details, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    return (this.buffers = { masked, width, height, textures, faced, shut: targetOf(gpu, closed) });
  }
}
