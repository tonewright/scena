import { ScenaError } from "../contract/error.ts";
import type { Finish } from "../contract/frame.ts";
import { covering, type Gpu } from "../gpu/gpu.ts";
import type { Program } from "../gpu/program.ts";
import { picture, sampled, targetOf } from "../gpu/target.ts";
import { COLOUR, HEAD } from "../glsl/chunks.ts";
import { UNITS } from "../glsl/units.ts";
import type { Pass } from "./pass.ts";

// The bloom is blurred at an eighth of the picture's size.
const SHRINK = 8;
const MAX_STOPS = 16;
const MAX_GAIN = 8;
const WHITE = [1, 1, 1] as const;

const OPAQUE = `${HEAD}
out vec4 opaque;
void main() { opaque = vec4(0.0); }`;

const BRIGHT = `${HEAD}
in vec2 uv;
uniform sampler2D picture;
uniform float threshold;
uniform float knee;
uniform vec3 gain;
out vec4 bright;

vec3 extract_light(vec2 at) {
  vec3 c = texture(picture, at).rgb;
  // Keep the blur in scene units so the exposure cannot overflow its half-float buffer.
  float luma = dot(c * gain, vec3(0.2126, 0.7152, 0.0722));
  float excess = luma - threshold;
  if (knee > 0.0 && abs(excess) < knee) {
    float t = 0.5 + 0.5 * (excess / knee);
    excess = knee * t * t;
  }
  return c * (max(excess, 0.0) / max(luma, 1e-4));
}

void main() {
  if (knee == 0.0) {
    bright = vec4(extract_light(uv), 1.0);
    return;
  }
  // Each bilinear read covers a pair of rows and columns at the usual 8:1 reduction.
  vec2 step_uv = fwidth(uv) * 0.25;
  vec3 sum = vec3(0.0);
  for (int y = 0; y < 4; y++) {
    for (int x = 0; x < 4; x++) sum += extract_light(uv + (vec2(x, y) - 1.5) * step_uv);
  }
  bright = vec4(sum * (1.0 / 16.0), 1.0);
}`;

const BLUR = `${HEAD}
in vec2 uv;
uniform sampler2D picture;
uniform vec2 way;
out vec4 blurred;

void main() {
  // A nine-texel Gaussian blur in five reads, each between two texels.
  vec3 sum = texture(picture, uv).rgb * 0.2270270270;
  sum += (texture(picture, uv + way * 1.3846153846).rgb + texture(picture, uv - way * 1.3846153846).rgb) * 0.3162162162;
  sum += (texture(picture, uv + way * 3.2307692308).rgb + texture(picture, uv - way * 3.2307692308).rgb) * 0.0702702703;
  blurred = vec4(sum, 1.0);
}`;

const FINISH = `${HEAD}
in vec2 uv;
uniform sampler2D picture;
uniform sampler2D bloom;
uniform float strength;
uniform float halo;
uniform float mirror;
uniform float ground;
uniform int tone;
uniform bool smooth_edges;
uniform bool fractional;
uniform vec3 gain;
${COLOUR}
out vec4 finished;

// The picture's alpha stores the share of each pixel that nothing covers.
vec4 drawn_at(vec2 at) {
  vec4 c = texture(picture, at);
  return vec4(c.rgb, 1.0 - c.a);
}

vec4 mirrored() {
  float below = ground - uv.y;
  vec2 at = vec2(uv.x, ground + below);
  vec2 wide = vec2(below * 0.035, 0.0), tall = vec2(0.0, below * 0.0175);
  vec4 sum = drawn_at(at) * 0.4;
  sum += (drawn_at(at + wide) + drawn_at(at - wide)) * 0.2;
  sum += (drawn_at(at + tall) + drawn_at(at - tall)) * 0.1;
  return sum * mirror * exp(-below * 16.0);
}

vec3 seen(vec3 light) {
  light *= gain;
  if (tone == 2) return scena_filmic(light);
  return tone == 1 ? scena_tone(light) : clamp(light, 0.0, 1.0);
}

// Work in bounded display light so a single HDR highlight cannot spill
// onto adjacent pixels. Leave multisample coverage at silhouettes intact.
vec3 neighbour(vec2 offset, vec3 centre, vec3 spill) {
  vec4 sample_colour = textureLod(picture, uv + offset, 0.0);
  return sample_colour.a < 0.001 ? clamp(seen(sample_colour.rgb + spill), 0.0, 1.0) : centre;
}

float brightness(vec3 colour) {
  return sqrt(max(0.0, dot(colour, vec3(0.2126, 0.7152, 0.0722))));
}

vec3 smooth_steps(vec3 centre, vec3 spill) {
  vec2 step_uv = 1.0 / vec2(textureSize(picture, 0));
  vec3 left = neighbour(vec2(-step_uv.x, 0.0), centre, spill);
  vec3 right = neighbour(vec2(step_uv.x, 0.0), centre, spill);
  vec3 up = neighbour(vec2(0.0, step_uv.y), centre, spill);
  vec3 down = neighbour(vec2(0.0, -step_uv.y), centre, spill);
  float level = brightness(centre);
  float x = abs(brightness(left) - level) + abs(brightness(right) - level);
  float y = abs(brightness(up) - level) + abs(brightness(down) - level);
  // A continuous stroke has a quiet axis. At a stair step favour the
  // quieter pair, easing toward all four neighbours at an isolated pixel.
  const float quiet_contrast = 0.035;
  if (min(x, y) <= quiet_contrast) return centre;
  // A one-pixel diagonal has no continuation on either axis.
  vec2 other = vec2(step_uv.x, -step_uv.y);
  float a = abs(brightness(neighbour(step_uv, centre, spill)) - level)
          + abs(brightness(neighbour(-step_uv, centre, spill)) - level);
  float b = abs(brightness(neighbour(other, centre, spill)) - level)
          + abs(brightness(neighbour(-other, centre, spill)) - level);
  float amount = smoothstep(quiet_contrast, 0.19, min(min(x, y), min(a, b)));
  float along = (y + 0.01) / (x + y + 0.02);
  vec3 mean = mix(up + down, left + right, along) * 0.5;
  return mix(centre, mean, 0.40 * amount);
}

vec3 phase_error(vec3 centre, vec2 offset) {
  vec3 a = textureLod(picture, uv + offset, 0.0).rgb;
  vec3 b = textureLod(picture, uv - offset, 0.0).rgb;
  return max(abs(a - centre), abs(b - centre));
}

// At fractional scales the canvas resamples the four coverage phases
// unevenly. Each half-texel offset averages one period. Require all
// four periods to agree before changing coverage, preserving edges.
vec4 resolve_coverage(vec4 c) {
  vec2 step_uv = 0.5 / vec2(textureSize(picture, 0));
  vec2 other = vec2(step_uv.x, -step_uv.y);
  vec4 a = textureLod(picture, uv + step_uv, 0.0);
  vec4 b = textureLod(picture, uv - step_uv, 0.0);
  vec4 d = textureLod(picture, uv + other, 0.0);
  vec4 e = textureLod(picture, uv - other, 0.0);
  vec4 spread = max(max(a, b), max(d, e)) - min(min(a, b), min(d, e));
  vec4 period = (a + b + d + e) * 0.25;
  float span = spread.a;
  float mean = 1.0 - period.a;
  // One of four samples in a four-pixel period changes its mean by 1/16.
  const float phase_step = 1.0 / 16.0;
  float weight = 1.0 - smoothstep(0.001, phase_step, span);
  // An empty phase has no colour to rescale. Leave sparse periods and
  // isolated silhouette samples alone. A full phase can still contribute.
  // Fade near a single sample of coverage per pixel (one quarter).
  weight *= smoothstep(0.20, 0.25, mean);
  weight *= 1.0 - smoothstep(0.19, 0.25, abs(c.a - mean));
  vec4 resolved = c * (mix(c.a, mean, weight) / c.a);

  // Over a second layer the phases can differ in colour alone. Accept
  // a low-contrast residual only when it repeats one period away along
  // both axes. A single line or glint lacks that continuation.
  vec3 delta = abs(resolved.rgb - period.rgb);
  float amplitude = max(max(delta.r, delta.g), delta.b);
  const float max_residual = 0.12; // Protect high-contrast detail in linear RGB.
  if (weight == 0.0 || amplitude < 0.001 || amplitude > max_residual) return resolved;
  vec2 step2 = step_uv * 4.0;
  vec3 across = phase_error(c.rgb, vec2(step2.x, 0.0));
  vec3 along = phase_error(c.rgb, vec2(0.0, step2.y));
  vec3 error = max(spread.rgb, max(across, along));
  float variation = max(max(error.r, error.g), error.b);
  float repeat = 1.0 - smoothstep(0.15, 0.90, variation / amplitude);
  repeat *= 1.0 - smoothstep(0.5 * max_residual, max_residual, amplitude);
  resolved.rgb = mix(resolved.rgb, period.rgb * (resolved.a / mean), weight * repeat);
  return resolved;
}

void main() {
  vec4 c = drawn_at(uv);
  if (smooth_edges && fractional && c.a > 0.001) c = resolve_coverage(c);
  bool opaque = c.a > 0.999;
  if (mirror > 0.0 && uv.y < ground) c += mirrored() * (1.0 - clamp(c.a, 0.0, 1.0));
  float there = clamp(c.a, 0.0, 1.0);
  vec3 spill = strength > 0.0 ? texture(bloom, uv).rgb * strength : vec3(0.0);
  vec3 lit = seen(c.rgb / max(c.a, 1e-4) + spill) * there;
  if (smooth_edges && opaque) lit = smooth_steps(clamp(lit, 0.0, 1.0), spill);
  if (strength > 0.0 && halo != 0.0) lit += seen(spill * halo) * (1.0 - there);
  // Browsers blend in sRGB, which darkens transparent areas. The output is the colour the light has over black, with
  // enough alpha to hold it.
  vec3 told = linear_to_srgb(lit);
  finished = vec4(told, max(there, max(told.r, max(told.g, told.b))));
}`;

const READS = { picture: UNITS.own, bloom: UNITS.own + 1 };

type Buffers = {
  width: number;
  height: number;
  drawn: ReturnType<typeof sampled>;
  whole: WebGLFramebuffer;
  small: readonly [WebGLFramebuffer, WebGLFramebuffer];
  textures: readonly [whole: WebGLTexture, one: WebGLTexture, other: WebGLTexture];
};

/** The multisampled linear-light buffer a picture is drawn in, and the final pass to the canvas. */
export class Finisher implements Pass {
  readonly programs: readonly Program[];
  private readonly opaque: Program | null;
  private readonly bright: Program;
  private readonly blur: Program;
  private readonly last: Program;
  private buffers: Buffers | null = null;

  constructor(private readonly gpu: Gpu) {
    this.opaque = gpu.samples > 1 ? gpu.compile(covering("The covered samples", OPAQUE, {})) : null;
    this.bright = gpu.compile(covering("The bloom's threshold", BRIGHT, READS));
    this.blur = gpu.compile(covering("The bloom's blur", BLUR, READS));
    this.last = gpu.compile(covering("The finish", FINISH, READS));
    this.programs = [this.bright, this.blur, this.last, ...(this.opaque ? [this.opaque] : [])];
  }

  /** Clear a buffer of this size and draw to it from now on. */
  begin(width: number, height: number): void {
    const { gl } = this.gpu;
    this.gpu.onto(this.sized(width, height).drawn.target, width, height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
  }

  // Keep the same single output at link and draw. A second output can trigger synchronous
  // shader compilation on first use. Blending to zero alpha instead can perturb float colour.
  covering(draw: () => void): void {
    const { gpu, opaque } = this;
    if (!opaque) return draw();
    const { gl } = gpu;
    this.marked(() => {
      gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      try {
        draw();
      } finally {
        gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      }
    }, () => {
      // The sample mask already accounts for coverage. Only untouched samples transmit light.
      gl.colorMask(false, false, false, true);
      gpu.cover(opaque);
    });
  }

  /** Resolve one sheet once, even when its folds overlap in arbitrary triangle order. */
  composite(draw: () => void): void {
    const { gl } = this.gpu;
    // Depth equality alone would include ties with the opaque surface underneath.
    gl.colorMask(false, false, false, false);
    this.marked(draw, () => {
      gl.colorMask(true, true, true, true);
      gl.depthFunc(gl.EQUAL);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      // The finish buffer stores remaining transmittance in alpha.
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      draw();
    });
  }

  /** Mark samples that win depth, then consume each mark once, even at a seam. */
  private marked(draw: () => void, resolve: () => void): void {
    const { gl } = this.gpu;
    try {
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.ALWAYS, 1, 1);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      draw();
      gl.stencilFunc(gl.EQUAL, 1, 1);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.ZERO);
      resolve();
    } finally {
      gl.disable(gl.STENCIL_TEST);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.depthFunc(gl.LESS);
      gl.colorMask(true, true, true, true);
    }
  }

  /** Draw the final picture to the canvas. `ground` is the height of the floor in the picture. */
  end({ bloom, smoothEdges = false, floor = 0, tone = true, exposure = 0, balance = WHITE }: Finish, ground: number, pixelScale: number): void {
    const { gpu, buffers } = this;
    if (!buffers) return;
    const scale = 2 ** exposure;
    const red = balance[0] * scale, green = balance[1] * scale, blue = balance[2] * scale;
    const { gl } = gpu;
    const { width, height, drawn, whole, small, textures: [picture, ...blurred] } = buffers;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, drawn.target);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, whole);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, drawn.target);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT, gl.STENCIL_ATTACHMENT]);

    if (bloom && bloom.strength > 0) {
      const [across, down] = shrunk(width, height);
      gpu.onto(small[0], across, down);
      gpu.bind(READS.picture, picture);
      gpu.use(this.bright);
      this.bright.vec3("gain", red, green, blue);
      this.bright.float("threshold", bloom.threshold);
      this.bright.float("knee", bloom.knee ?? 0);
      gpu.cover(this.bright);
      for (const [from, to, x, y] of [[0, 1, 1 / across, 0], [1, 0, 0, 1 / down]] as const) {
        gpu.onto(small[to], across, down);
        gpu.bind(READS.picture, blurred[from]);
        gpu.use(this.blur);
        this.blur.vec2("way", x, y);
        gpu.cover(this.blur);
      }
    }

    gpu.onto(null, width, height);
    gpu.bind(READS.picture, picture);
    gpu.bind(READS.bloom, blurred[0]);
    gpu.use(this.last);
    this.last.vec3("gain", red, green, blue);
    this.last.float("strength", bloom?.strength ?? 0);
    this.last.float("halo", bloom?.halo ?? 1);
    this.last.float("mirror", floor);
    this.last.float("ground", ground);
    this.last.int("smooth_edges", smoothEdges ? 1 : 0);
    this.last.int("fractional", Number.isInteger(pixelScale) ? 0 : 1);
    this.last.int("tone", tone === "filmic" ? 2 : tone ? 1 : 0);
    gpu.cover(this.last);
  }

  /** Free the buffers. The next picture makes them again. */
  release(): void {
    if (!this.buffers) return;
    const { gl } = this.gpu;
    const { drawn, whole, small, textures } = this.buffers;
    for (const target of [drawn.target, whole, ...small]) gl.deleteFramebuffer(target);
    for (const buffer of drawn.buffers) gl.deleteRenderbuffer(buffer);
    for (const texture of textures) this.gpu.forget(texture);
    this.buffers = null;
  }

  dispose(): void {
    this.release();
    for (const program of this.programs) this.gpu.drop(program);
  }

  private sized(width: number, height: number): Buffers {
    if (this.buffers?.width === width && this.buffers.height === height) return this.buffers;
    this.release();
    const { gpu } = this;
    const { gl } = gpu;
    const drawn = sampled(gpu, width, height);
    const [across, down] = shrunk(width, height);
    const whole = picture(gpu, gl.RGBA16F, width, height, gl.LINEAR);
    const [one, other] = [0, 1].map(() => picture(gpu, gl.RGBA16F, across, down, gl.LINEAR));
    return (this.buffers = { width, height, drawn, whole: targetOf(gpu, whole), small: [targetOf(gpu, one), targetOf(gpu, other)], textures: [whole, one, other] });
  }
}

/** Reject invalid colour settings before the first draw of a lit frame. */
export function checkFinish({ floor = 0, exposure = 0, balance = WHITE, tone = true, bloom, smoothEdges = false }: Finish): void {
  if (typeof smoothEdges !== "boolean") throw new ScenaError("smoothEdges must be a boolean.", { code: "INVALID_FINISH" });
  if (typeof tone !== "boolean" && tone !== "filmic") throw new ScenaError("Tone must be true, false or filmic.", { code: "INVALID_FINISH" });
  if (!nonnegative(floor)) throw new ScenaError("Floor strength must be finite and nonnegative.", { code: "INVALID_FINISH" });
  if (bloom) {
    const { knee = 0, threshold, strength, halo = 1 } = bloom;
    if (!nonnegative(threshold) || !nonnegative(strength) || !nonnegative(halo)) {
      throw new ScenaError("Bloom threshold, strength and halo must be finite and nonnegative.", { code: "INVALID_FINISH" });
    }
    if (!nonnegative(knee) || knee > threshold) {
      throw new ScenaError("Bloom knee must be between zero and the threshold.", { code: "INVALID_FINISH" });
    }
  }
  if (!Number.isFinite(exposure) || Math.abs(exposure) > MAX_STOPS) {
    throw new ScenaError(`Exposure must be between -${MAX_STOPS} and ${MAX_STOPS} stops.`, { code: "INVALID_FINISH" });
  }
  if (!balance || balance.length !== 3 || !validGain(balance[0]) || !validGain(balance[1]) || !validGain(balance[2])) {
    throw new ScenaError(`Colour balance needs three linear multipliers between 0 and ${MAX_GAIN}.`, { code: "INVALID_FINISH" });
  }
}

function nonnegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function validGain(value: number): boolean {
  return nonnegative(value) && value <= MAX_GAIN;
}

function shrunk(width: number, height: number): [number, number] {
  return [Math.max(1, Math.floor(width / SHRINK)), Math.max(1, Math.floor(height / SHRINK))];
}
