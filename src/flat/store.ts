import { ScenaError } from "../contract/error.ts";
import type { Gpu } from "../gpu/gpu.ts";
import { formatsOf, sideOf, storedAs } from "../gpu/formats.ts";
import { bytesOf, chainOf, isBlocks, isColour, type Lack, type Sheet } from "./sheet.ts";

/** Memory that sheets shown earlier may keep, so switching back is fast: three of 2048 by 2048 uncompressed. */
const KEPT_BYTES = 64 * 1024 * 1024;

/** A chain of levels on the GPU, and the largest of them read so far. */
type Run = { readonly texture: WebGLTexture; base: number };

/** One sheet on the GPU: its file's levels, and the levels generated for a file that has only its largest. */
export type Held = { readonly sheet: Sheet; readonly stored: Sheet; readonly decoded: boolean; readonly own: Run; readonly made: Run | null; readonly bytes: number };

/** The sheets on the GPU, each with the levels read so far. */
export class Store {
  private readonly held = new Map<string, Held>();
  private readonly formats: readonly string[];

  constructor(private readonly gpu: Gpu) {
    this.formats = formatsOf(gpu.gl);
  }

  /** Whether this GPU supports textures as large as `sheet`. */
  fits(sheet: Sheet): boolean {
    return Math.max(sheet.width, sheet.height) <= this.gpu.side;
  }

  /**
   * The sheet named `key`. A new one gets storage for every level, none read yet. The oldest of the others
   * are freed when over the budget.
   */
  take(key: string, sheet: Sheet): Held {
    const was = this.held.get(key);
    if (was && isSame(was.sheet, sheet)) {
      this.held.delete(key);
      this.held.set(key, was);
      this.keep(was);
      return was;
    }
    if (!this.fits(sheet)) throw new ScenaError(`This GPU cannot show a ${sheet.width} by ${sheet.height} texture.`, { code: "GPU_LIMIT" });
    this.drop(key);
    const held = this.make(sheet);
    this.held.set(key, held);
    this.keep(held);
    return held;
  }

  /** Free the oldest sheets until all but `shown` fit in `most` bytes. */
  keep(shown: Held | null, most = KEPT_BYTES): void {
    const others = [...this.held].filter(([, one]) => one !== shown);
    let total = others.reduce((sum, [, { bytes }]) => sum + bytes, 0);
    for (const [key, { bytes }] of others) {
      if (total <= most) break;
      total -= bytes;
      this.drop(key);
    }
  }

  /** Write the file's levels starting at `from`, one after another, as many as `data` holds complete. */
  levels({ stored, own }: Held, from: number, data: Uint8Array): void {
    this.write(stored, own, from, stored.levels, 0, data);
  }

  /** Write generated levels starting at `from`, as RGBA, for a file with only its largest. */
  made({ sheet, made }: Held, from: number, data: Uint8Array): void {
    if (made && from >= 1) this.write({ ...sheet, format: "rgba8" }, made, from, chainOf(sheet), 1, data);
  }

  dispose(): void {
    for (const key of [...this.held.keys()]) this.drop(key);
  }

  private write(sheet: Sheet, run: Run, from: number, to: number, first: number, data: Uint8Array): void {
    const { gl } = this.gpu;
    this.gpu.edit(run.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    let at = 0;
    let level = from;
    for (; level < to; level++) {
      const size = bytesOf(sheet, level);
      if (at + size > data.length) break;
      const bytes = data.subarray(at, at + size);
      const [width, height] = sideOf(sheet.width, sheet.height, level);
      if (isBlocks(sheet.format)) gl.compressedTexSubImage2D(gl.TEXTURE_2D, level - first, 0, 0, width, height, this.stored(sheet), bytes);
      else gl.texSubImage2D(gl.TEXTURE_2D, level - first, 0, 0, width, height, sheet.format === "r8" ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      at += size;
    }
    if (level === from) return;
    // Levels count as read only if they join those already read, so a gap is never drawn from.
    if (level < run.base) return;
    run.base = Math.min(run.base, from);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, run.base - first);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, to - 1 - first);
  }

  private make(sheet: Sheet): Held {
    const decoded = !this.isTaken(sheet);
    const stored: Sheet = decoded ? { ...sheet, format: "rgba8" } : sheet;
    const chain = chainOf(sheet);
    const own = this.room(this.stored(stored), sheet.levels, sheet.width, sheet.height);
    let bytes = 0;
    for (let level = 0; level < sheet.levels; level++) bytes += bytesOf(stored, level);
    let made: Run | null = null;
    if (chain > sheet.levels) {
      const plain: Sheet = { ...sheet, format: "rgba8", srgb: isColour(sheet) };
      try {
        made = { texture: this.room(this.stored(plain), chain - 1, ...sideOf(sheet.width, sheet.height, 1)), base: chain };
      } catch (why) {
        this.gpu.forget(own);
        throw why;
      }
      for (let level = 1; level < chain; level++) bytes += bytesOf(plain, level);
    }
    return { sheet, stored, decoded, own: { texture: own, base: sheet.levels }, made, bytes };
  }

  private room(format: number, levels: number, width: number, height: number): WebGLTexture {
    const { gl } = this.gpu;
    const texture = gl.createTexture();
    this.gpu.edit(texture);
    // Clear earlier errors, so the next one read belongs to this call.
    while (gl.getError() !== gl.NO_ERROR && !gl.isContextLost());
    gl.texStorage2D(gl.TEXTURE_2D, levels, format, width, height);
    if (gl.getError() !== gl.NO_ERROR) {
      this.gpu.forget(texture);
      throw new ScenaError(`The GPU has no room for a ${width} by ${height} texture.`, { code: "GPU_LIMIT" });
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private drop(key: string): void {
    const held = this.held.get(key);
    if (!held) return;
    this.gpu.forget(held.own.texture);
    if (held.made) this.gpu.forget(held.made.texture);
    this.held.delete(key);
  }

  private isTaken({ format, width, height }: Sheet): boolean {
    if (format === "bgra8" || format === "r8") return true;
    // WebGL refuses a block texture whose largest level is not whole blocks, though a file may hold one.
    return this.formats.includes(format) && (!isBlocks(format) || (width % 4 === 0 && height % 4 === 0));
  }

  private stored({ format, srgb }: Sheet): number {
    const { gl } = this.gpu;
    if (format === "r8") return gl.R8;
    return storedAs(gl, format === "bgra8" ? "rgba8" : format, srgb);
  }
}

/** The largest level of a sheet read so far, or its level count if none is. */
export function finestOf({ sheet, own, made }: Held): number {
  return Math.min(own.base < sheet.levels ? own.base : chainOf(sheet), made?.base ?? Infinity);
}

/** The level drawn when `level` is requested, as the shader chooses it. */
export function heldAt(held: Held, level: number): number {
  const { sheet, made } = held;
  const last = chainOf(sheet) - 1;
  const at = Math.min(Math.max(level, finestOf(held)), last);
  const begun = made?.base ?? last + 1;
  if (at < sheet.levels || at >= begun) return at;
  return begun <= last ? begun : sheet.levels - 1;
}

/** What must be read before a level can be drawn; null if nothing. */
export function lackOf({ sheet, decoded, own, made }: Held, level: number): Lack | null {
  const at = Math.min(Math.max(level, 0), chainOf(sheet) - 1);
  if (made && at >= 1) return at < made.base ? { of: "made", from: at, to: made.base } : null;
  return at < own.base ? { of: "file", decoded, from: at, to: own.base } : null;
}

function isSame(a: Sheet, b: Sheet): boolean {
  return a.format === b.format && a.srgb === b.srgb && a.width === b.width && a.height === b.height && a.levels === b.levels;
}
