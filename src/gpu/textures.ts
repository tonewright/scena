import { ScenaError } from "../contract/error.ts";
import type { Format, Rect, Texture } from "../contract/texture.ts";
import { HEAD } from "../glsl/chunks.ts";
import { UNITS } from "../glsl/units.ts";
import { BLOCK_FORMATS, bytesOf, formatsOf, levelsOf, sideOf } from "./formats.ts";
import { covering, type Gpu } from "./gpu.ts";
import type { Program } from "./program.ts";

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

/** The textures, by name. */
export class Textures {
  readonly formats: readonly Format[];
  private readonly most: number;
  private readonly held = new Map<string, Held>();
  private readonly fold: Program;
  private readonly target: WebGLFramebuffer;
  /** Textures added before the program that converts them had compiled. */
  private readonly waiting = new Map<string, Texture>();
  private made = 0;

  constructor(private readonly gpu: Gpu) {
    const { gl } = gpu;
    this.formats = formatsOf(gl);
    this.most = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.fold = gpu.compile(covering("The texture fold", FOLD, { from: UNITS.spare }));
    this.target = gl.createFramebuffer();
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

  /**
   * Whether every texture can be drawn with. Creates those that were waiting for the conversion program once it has
   * compiled.
   */
  settle(): boolean {
    if (this.waiting.size === 0) return true;
    if (this.fold.failed) throw this.fold.failed;
    if (!this.fold.ready) return false;
    for (const [key, texture] of this.waiting) this.hold(key, texture);
    this.waiting.clear();
    return true;
  }

  /** Add `texture` as `key`, replacing any of that name. */
  put(key: string, texture: Texture): void {
    this.checked(key, texture);
    this.waiting.delete(key);
    if (isFolded(texture) && !this.fold.ready) this.waiting.set(key, { ...texture, data: texture.data.slice() });
    else this.hold(key, texture);
  }

  /** Overwrite a rectangle of `key`, RGBA rows. Its smaller levels are updated before the next frame. */
  write(key: string, { x, y, width, height }: Rect, data: Uint8Array): void {
    const held = this.held.get(key);
    if (!held) throw new ScenaError(this.waiting.has(key) ? `The texture ${key} is not ready yet: await the viewer's ready().` : `The viewer has no texture named ${key}.`);
    if (!held.plain) throw new ScenaError(`The texture ${key} is not plain rgba8, so part of it cannot be written.`);
    if (x < 0 || y < 0 || x + width > held.width || y + height > held.height || data.length < width * height * 4) throw new ScenaError(`${width} by ${height} texels at ${x}, ${y} are not all in ${key}, or are not all given.`);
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
    this.waiting.delete(key);
  }

  dispose(): void {
    for (const key of [...this.held.keys()]) this.drop(key);
    this.waiting.clear();
    this.gpu.gl.deleteFramebuffer(this.target);
    this.gpu.drop(this.fold);
  }

  private hold(key: string, texture: Texture): void {
    const made = this.make(texture);
    this.drop(key);
    const [width, height] = drawnOf(texture);
    this.held.set(key, { texture: made, width, height, srgb: texture.srgb, plain: texture.format === "rgba8" && texture.keep === undefined, id: this.made++, stale: false });
  }

  private make(texture: Texture): WebGLTexture {
    const { gpu } = this;
    const { gl } = gpu;
    const { format, data, levels = 1, srgb, wrap } = texture;
    const [across, down] = drawnOf(texture);
    const made = gl.createTexture();
    gpu.edit(made);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (format !== "rgba8" && !isFolded(texture)) this.blocks(texture, levels);
    else {
      gl.texStorage2D(gl.TEXTURE_2D, levelsOf(across, down), srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, across, down);
      if (isFolded(texture)) this.folded(texture, made, across, down);
      else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, across, down, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gpu.edit(made);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    const edge = wrap === "repeat" ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, edge);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, edge);
    if (gpu.anisotropy > 1) gl.texParameterf(gl.TEXTURE_2D, 0x84fe, gpu.anisotropy);
    return made;
  }

  /** Upload a block texture's levels unchanged to the bound texture. */
  private blocks({ format, width, height, data, srgb }: Texture, levels: number): void {
    const { gl } = this.gpu;
    const blocks = BLOCK_FORMATS[format as keyof typeof BLOCK_FORMATS];
    const stored = (srgb ? blocks.srgb : null) ?? blocks.linear;
    gl.texStorage2D(gl.TEXTURE_2D, levels, stored, width, height);
    let at = 0;
    for (let level = 0; level < levels; level++) {
      const [across, down] = sideOf(width, height, level);
      const size = bytesOf(format, across, down);
      gl.compressedTexSubImage2D(gl.TEXTURE_2D, level, 0, 0, across, down, stored, data.subarray(at, at + size));
      at += size;
    }
  }

  /** Draw the texture's top level into `into`. Each texel is the mean of those it covers. */
  private folded(texture: Texture, into: WebGLTexture, across: number, down: number): void {
    const { gpu } = this;
    const { gl } = gpu;
    const { format, width, height, data, srgb, keep } = texture;
    const from = gl.createTexture();
    gpu.edit(from);
    if (format === "rgba8") {
      gl.texStorage2D(gl.TEXTURE_2D, 1, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, width, height);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    } else this.blocks(texture, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    // One framebuffer for all, with no completeness check: these formats are always complete, and checking waits for
    // the GPU.
    gpu.onto(this.target, across, down);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, into, 0);
    gpu.use(this.fold);
    this.fold.ivec2("ratio", Math.max(1, Math.floor(width / across)), Math.max(1, Math.floor(height / down)));
    this.fold.int("keep", keep?.channel ?? -1);
    this.fold.float("least", keep?.from ?? 0);
    gpu.cover(this.fold);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gpu.forget(from);
  }

  private checked(key: string, texture: Texture): void {
    const { format, width, height, data, levels = 1, srgb } = texture;
    const refuse = (why: string): never => {
      throw new ScenaError(`The texture ${key} ${why}.`);
    };
    if (!this.formats.includes(format)) refuse(`is in ${format}, which this GPU cannot read`);
    if (srgb && format !== "rgba8" && BLOCK_FORMATS[format].srgb === null) refuse(`is ${format}, which holds no sRGB colour`);
    if (!areSides(width, height)) refuse(`is ${width} by ${height} texels, which is no size`);
    if (Math.max(width, height) > this.most) refuse(`is ${width} by ${height}, and ${this.most} a side is the most this GPU holds`);
    if (format !== "rgba8" && (width % 4 !== 0 || height % 4 !== 0)) refuse(`is ${width} by ${height} in ${format}, and WebGL needs whole blocks of 4 by 4: pass it as rgba8`);
    if (!Number.isInteger(levels) || levels < 1 || levels > levelsOf(width, height)) refuse(`says it has ${levels} levels, and ${levelsOf(width, height)} is the most at its size`);
    const [across, down] = drawnOf(texture);
    if (!areSides(across, down) || across > width || down > height) refuse(`is ${width} by ${height} and cannot be drawn at ${across} by ${down}`);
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
