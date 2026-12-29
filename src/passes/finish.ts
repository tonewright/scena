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
const WHITE = [1, 1, 1] as const;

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

void main() {
  vec4 c = drawn_at(uv);
  if (mirror > 0.0 && uv.y < ground) c += mirrored() * (1.0 - clamp(c.a, 0.0, 1.0));
  float there = clamp(c.a, 0.0, 1.0);
  vec3 spill = strength > 0.0 ? texture(bloom, uv).rgb * strength : vec3(0.0);
  vec3 lit = seen(c.rgb / max(c.a, 1e-4) + spill) * there;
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
  private readonly bright: Program;
  private readonly blur: Program;
  private readonly last: Program;
  private buffers: Buffers | null = null;

  constructor(private readonly gpu: Gpu) {
    this.bright = gpu.compile(covering("The bloom's threshold", BRIGHT, READS));
    this.blur = gpu.compile(covering("The bloom's blur", BLUR, READS));
    this.last = gpu.compile(covering("The finish", FINISH, READS));
    this.programs = [this.bright, this.blur, this.last];
  }

  /** Clear a buffer of this size and draw to it from now on. */
  begin(width: number, height: number): void {
    const { gl } = this.gpu;
    this.gpu.onto(this.sized(width, height).drawn.target, width, height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  /**
   * Run `then` with alpha as coverage: it sets how many of a pixel's samples are drawn. Blending keeps the colour and
   * writes zero alpha. Otherwise the alpha would be counted a second time.
   */
  covering(then: () => void): void {
    const { gl } = this.gpu;
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ZERO, gl.ZERO, gl.ZERO);
    try {
      then();
    } finally {
      gl.disable(gl.BLEND);
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    }
  }

  /** Draw the final picture to the canvas. `ground` is the height of the floor in the picture. */
  end({ bloom, floor = 0, tone = true, exposure = 0, balance = WHITE }: Finish, ground: number): void {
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
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);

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
export function checkFinish({ exposure = 0, balance = WHITE, tone = true, bloom }: Finish): void {
  if (typeof tone !== "boolean" && tone !== "filmic") throw new ScenaError("Tone must be true, false or filmic.");
  if (bloom && bloom.knee !== undefined) {
    const { knee, threshold } = bloom;
    if (!Number.isFinite(knee) || !Number.isFinite(threshold) || knee < 0 || knee > threshold) {
      throw new ScenaError("Bloom knee must be between zero and the threshold.");
    }
  }
  if (!Number.isFinite(exposure) || Math.abs(exposure) > 16) {
    throw new ScenaError("Exposure must be between -16 and 16 stops.");
  }
  if (!balance || balance.length !== 3 || !validGain(balance[0]) || !validGain(balance[1]) || !validGain(balance[2])) {
    throw new ScenaError("Colour balance needs three linear multipliers between 0 and 8.");
  }
}

function validGain(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 8;
}

function shrunk(width: number, height: number): [number, number] {
  return [Math.max(1, Math.floor(width / SHRINK)), Math.max(1, Math.floor(height / SHRINK))];
}
