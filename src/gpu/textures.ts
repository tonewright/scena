import { ScenaError } from "../contract/error.ts";
import type { Format, Rect, Texture } from "../contract/texture.ts";
import { HEAD } from "../glsl/chunks.ts";
import { UNITS } from "../glsl/units.ts";
import { BLOCK_FORMATS, bytesOf, formatsOf, levelsOf, sideOf, storedAs } from "./formats.ts";
import { covering, type Gpu } from "./gpu.ts";
import { Pace } from "./pace.ts";
import type { Program } from "./program.ts";

const TEXTURE_MAX_ANISOTROPY_EXT = 0x84fe;

function allocate(gl: WebGL2RenderingContext): WebGLTexture {
  const texture = gl.createTexture();
  if (texture) return texture;
  if (gl.isContextLost()) throw new ScenaError("WebGL context lost during texture upload.", { code: "CONTEXT_LOST" });
  throw new ScenaError("The GPU could not allocate a texture.", { code: "GPU_LIMIT" });
}

const FOLD = `${HEAD}
uniform ivec2 ratio;
uniform int keep;
uniform float least;
uniform sampler2D from;
out vec4 folded;

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) * ratio;
  vec4 sum = vec4(0.0);
  for (int y = 0; y < ratio.y; y++) {
    for (int x = 0; x < ratio.x; x++) {
      vec4 texel = texelFetch(from, at + ivec2(x, y), 0);
      // Half a byte lower, because a stored value is not exactly the number it was written from.
      sum += keep < 0 ? texel : vec4(step(least - 0.5 / 255.0, texel[keep]));
    }
  }
  folded = sum / float(ratio.x * ratio.y);
}`;

type Held = { readonly texture: WebGLTexture; readonly width: number; readonly height: number; readonly srgb: boolean; readonly plain: boolean; id: number; /** Its smaller levels are out of date. */ stale: boolean };

/** Makes a texture, and yields the bytes of each upload on the way. */
type Steps = Generator<number, WebGLTexture>;

type Waiting = { readonly texture: Texture; readonly folded: boolean; readonly steps: Steps; /** Why it cannot be uploaded. */ failed: ScenaError | null };

// The most uploaded in one call.
const BAND = 1 << 20;

/** The textures, by name. */
export class Textures {
  readonly formats: readonly Format[];
  private readonly held = new Map<string, Held>();
  private readonly fold: Program;
  private readonly target: WebGLFramebuffer;
  /** Textures to be uploaded later, or converted once that program has compiled. */
  private readonly waiting = new Map<string, Waiting>();
  private made = 0;
  private readonly pace: Pace;

  constructor(private readonly gpu: Gpu) {
    const { gl } = gpu;
    this.formats = formatsOf(gl);
    this.fold = gpu.compile(covering("The texture fold", FOLD, { from: UNITS.spare }));
    this.target = gl.createFramebuffer();
    this.pace = new Pace(gpu);
  }

  /** A number that changes each time a texture is written, or -1 if there is no such texture. */
  stateOf(key: string | undefined): number {
    return key === undefined ? -1 : (this.held.get(key)?.id ?? -1);
  }

  has(key: string): boolean {
    return this.held.has(key) || this.waiting.has(key);
  }

  isSrgb(key: string): boolean {
    return this.held.get(key)?.srgb ?? false;
  }

  /** Whether any texture is still to be uploaded, or could not be. */
  get isBusy(): boolean {
    return this.waiting.size > 0;
  }

  /** Whether `key` is still to be uploaded. Throws if it could not be. */
  isWaiting(key: string): boolean {
    const one = this.waiting.get(key);
    const failed = one && this.failureOf(one);
    if (failed) throw failed;
    return one !== undefined;
  }

  /** Whether no more can be uploaded. Throws then if one could not be. */
  isDone(): boolean {
    const failures = [...this.waiting.values()].map((one) => this.failureOf(one));
    if (failures.includes(null)) return false;
    if (failures.length > 0) throw failures[0];
    return true;
  }

  /** Upload the next share of what waits. Returns whether to call it again. */
  advance(): boolean {
    const { pace } = this;
    if (!this.isBusy) pace.rest();
    else if (pace.next()) {
      for (const [key, one] of this.waiting) {
        if (this.isStuck(one) || one.failed) continue;
        this.finish(key, one, true);
        if (this.waiting.has(key) && !one.failed) break;
      }
      pace.end();
    }
    return [...this.waiting.values()].some((one) => !this.failureOf(one));
  }

  /**
   * Add `texture` as `key`, replacing any of that name. A new one waits if this share is used up. A replacement does
   * not, or one replaced on every frame would never be drawn.
   */
  put(key: string, texture: Texture): void {
    this.checked(key, texture);
    const isNew = !this.has(key);
    const one: Waiting = { texture, folded: isFolded(texture), steps: this.make(texture), failed: null };
    if (!this.isStuck(one) && (!isNew || this.pace.fits(texture.data.length))) {
      this.finish(key, one);
      if (one.failed) throw one.failed;
      return;
    }
    this.abandon(key);
    this.waiting.set(key, one);
  }

  /** Overwrite a rectangle of `key`, RGBA rows. Its smaller levels are updated before the next frame. */
  write(key: string, { x, y, width, height }: Rect, data: Uint8Array): void {
    const waiting = this.waiting.get(key);
    if (waiting && !waiting.failed && !this.isStuck(waiting)) this.finish(key, waiting);
    if (waiting?.failed) throw waiting.failed;
    const held = this.held.get(key);
    if (!held) throw new ScenaError(this.waiting.has(key) ? `The texture ${key} is not ready yet: await the viewer's ready().` : `The viewer has no texture named ${key}.`, { code: "INVALID_TEXTURE" });
    if (!held.plain) throw new ScenaError(`The texture ${key} is not plain rgba8, so part of it cannot be written.`, { code: "INVALID_TEXTURE" });
    if (x < 0 || y < 0 || x + width > held.width || y + height > held.height || data.length < width * height * 4) throw new ScenaError(`${width} by ${height} texels at ${x}, ${y} are not all in ${key}, or are not all given.`, { code: "INVALID_TEXTURE" });
    if (width === 0 || height === 0) return;
    const { gl } = this.gpu;
    this.gpu.edit(held.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    held.id = this.made++;
    held.stale = true;
  }

  /** Regenerate the smaller levels of textures written to, once each. */
  refresh(): void {
    const { gl } = this.gpu;
    for (const held of this.held.values()) {
      if (!held.stale) continue;
      this.gpu.edit(held.texture);
      gl.generateMipmap(gl.TEXTURE_2D);
      held.stale = false;
    }
  }

  /** Bind `key` to `unit`. Returns whether the texture exists. */
  bind(unit: number, key: string | undefined): boolean {
    const held = key === undefined ? undefined : this.held.get(key);
    if (held) this.gpu.bind(unit, held.texture);
    return held !== undefined;
  }

  drop(key: string): void {
    const held = this.held.get(key);
    if (held) this.gpu.forget(held.texture);
    this.held.delete(key);
    this.abandon(key);
  }

  dispose(): void {
    for (const key of [...this.held.keys(), ...this.waiting.keys()]) this.drop(key);
    this.gpu.gl.deleteFramebuffer(this.target);
    this.pace.dispose();
    this.gpu.drop(this.fold);
  }

  private abandon(key: string): void {
    // Ends its steps, which frees what they made so far.
    this.waiting.get(key)?.steps.return(null as never);
    this.waiting.delete(key);
  }

  private hold(key: string, texture: Texture, made: WebGLTexture): void {
    this.drop(key);
    const [width, height] = drawnOf(texture);
    this.held.set(key, { texture: made, width, height, srgb: texture.srgb, plain: texture.format === "rgba8" && texture.keep === undefined, id: this.made++, stale: false });
  }

  /** Upload the rest of `key`, or with `paced` what fits in this share. A failure is kept in `one`. */
  private finish(key: string, one: Waiting, paced = false): void {
    const { texture, steps } = one;
    // A buffer that was transferred away reads as empty.
    if (texture.data.length === 0) {
      steps.return(null as never);
      one.failed = new ScenaError(`The texture ${key} could not be uploaded: its data is gone. Keep it until the viewer's ready() resolves.`, { code: "TEXTURE_UPLOAD" });
      return;
    }
    try {
      while (!paced || this.pace.fits(BAND)) {
        const step = steps.next();
        if (step.done) return this.hold(key, texture, step.value);
        this.pace.spend(step.value);
      }
    } catch (why) {
      steps.return(null as never);
      one.failed = why instanceof ScenaError ? why : new ScenaError(`The texture ${key} could not be uploaded.`, { code: "TEXTURE_UPLOAD", cause: why });
    }
  }

  private failureOf({ folded, failed }: Waiting): ScenaError | null {
    return failed ?? (folded ? this.fold.failed : null);
  }

  private isStuck({ folded }: Waiting): boolean {
    return folded && !this.fold.ready;
  }

  /** Make `texture` on the GPU in steps. Each yields the bytes it uploaded. */
  private *make(texture: Texture): Steps {
    const { gpu } = this;
    const { gl } = gpu;
    const { format, levels = 1, srgb, wrap } = texture;
    const [across, down] = drawnOf(texture);
    const folded = isFolded(texture);
    const made = allocate(gl);
    let whole = false;
    try {
      if (folded) yield* this.folded(texture, made, across, down);
      else {
        gpu.edit(made);
        gl.texStorage2D(gl.TEXTURE_2D, format === "rgba8" ? levelsOf(across, down) : levels, storedAs(gl, format, srgb), across, down);
        yield* this.upload(texture, made, levels);
      }
      gpu.edit(made);
      if (folded) gl.generateMipmap(gl.TEXTURE_2D);
      else if (format === "rgba8" && levels < levelsOf(across, down)) {
        // The rest are made from the smallest one given.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, levels - 1);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
      }
      const edge = wrap === "repeat" ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, edge);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, edge);
      if (gpu.anisotropy > 1) gl.texParameterf(gl.TEXTURE_2D, TEXTURE_MAX_ANISOTROPY_EXT, gpu.anisotropy);
      whole = true;
      return made;
    } finally {
      if (!whole) gpu.forget(made);
    }
  }

  /** Upload the first `levels` levels unchanged into `into`, a band of rows at a time. */
  private *upload({ format, width, height, data, srgb }: Texture, into: WebGLTexture, levels: number): Generator<number, void> {
    const { gl } = this.gpu;
    const stored = storedAs(gl, format, srgb);
    const tall = format === "rgba8" ? 1 : 4;
    let at = 0;
    for (let level = 0; level < levels; level++) {
      const [across, down] = sideOf(width, height, level);
      const band = Math.max(1, Math.floor(BAND / bytesOf(format, across, tall))) * tall;
      for (let y = 0; y < down; y += band) {
        const rows = Math.min(band, down - y);
        const size = bytesOf(format, across, rows);
        const bytes = data.subarray(at, at + size);
        // Bound for each band, because other work may run between two.
        this.gpu.edit(into);
        if (format === "rgba8") gl.texSubImage2D(gl.TEXTURE_2D, level, 0, y, across, rows, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        else gl.compressedTexSubImage2D(gl.TEXTURE_2D, level, 0, y, across, rows, stored, bytes);
        at += size;
        yield size;
      }
    }
  }

  /** Draw the texture's top level into `into`. Each texel is the mean of those it covers. */
  private *folded(texture: Texture, into: WebGLTexture, across: number, down: number): Generator<number, void> {
    const { gpu } = this;
    const { gl } = gpu;
    const { format, width, height, srgb, keep } = texture;
    const from = allocate(gl);
    try {
      gpu.edit(from);
      gl.texStorage2D(gl.TEXTURE_2D, 1, storedAs(gl, format, srgb), width, height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      yield* this.upload(texture, from, 1);
      gpu.edit(into);
      gl.texStorage2D(gl.TEXTURE_2D, levelsOf(across, down), storedAs(gl, "rgba8", srgb), across, down);
      gpu.edit(from);
      // One framebuffer for all, with no completeness check: these formats are always complete, and checking waits for
      // the GPU.
      gpu.onto(this.target, across, down);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, into, 0);
      gpu.use(this.fold);
      this.fold.ivec2("ratio", width / across, height / down);
      this.fold.int("keep", keep?.channel ?? -1);
      this.fold.float("least", keep?.from ?? 0);
      gpu.cover(this.fold);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } finally {
      gpu.forget(from);
    }
  }

  private checked(key: string, texture: Texture): void {
    const { format, width, height, data, levels = 1, srgb } = texture;
    const refuse = (why: string): never => {
      throw new ScenaError(`The texture ${key} ${why}.`, { code: "INVALID_TEXTURE" });
    };
    if (!this.formats.includes(format)) refuse(`is in ${format}, which this GPU cannot read`);
    if (srgb && format !== "rgba8" && BLOCK_FORMATS[format].srgb === null) refuse(`is ${format}, which holds no sRGB colour`);
    if (!areSides(width, height)) refuse(`is ${width} by ${height} texels, which is not a size`);
    if (Math.max(width, height) > this.gpu.side) refuse(`is ${width} by ${height}, and ${this.gpu.side} a side is the most this GPU supports`);
    if (format !== "rgba8" && (width % 4 !== 0 || height % 4 !== 0)) refuse(`is ${width} by ${height} in ${format}, and WebGL needs whole blocks of 4 by 4: pass it as rgba8`);
    if (!Number.isInteger(levels) || levels < 1 || levels > levelsOf(width, height)) refuse(`has ${levels} levels, and ${levelsOf(width, height)} is the most at its size`);
    const [across, down] = drawnOf(texture);
    if (!areSides(across, down) || width % across !== 0 || height % down !== 0) refuse(`is ${width} by ${height} and cannot be drawn at ${across} by ${down}, which does not divide it`);
    let bytes = 0;
    for (let level = 0; level < levels; level++) bytes += bytesOf(format, ...sideOf(width, height, level));
    if (data.length < bytes) refuse(`is ${width} by ${height} in ${format}: ${bytes} bytes, and ${data.length} were given`);
  }
}

function areSides(width: number, height: number): boolean {
  return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0;
}

function drawnOf({ drawn, width, height }: Texture): readonly [number, number] {
  return drawn ?? [width, height];
}

/**
 * Whether it must be drawn into its final texture on the GPU instead of uploaded unchanged: it is made smaller, turned
 * into a mask, or has a block format without its smaller levels.
 */
function isFolded(texture: Texture): boolean {
  const { format, width, height, levels = 1, keep } = texture;
  const [across, down] = drawnOf(texture);
  return across !== width || down !== height || keep !== undefined || (format !== "rgba8" && levels === 1 && levelsOf(width, height) > 1);
}
