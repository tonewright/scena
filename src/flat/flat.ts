import { ScenaError } from "../contract/error.ts";
import { sideOf } from "../gpu/formats.ts";
import { covering, Gpu } from "../gpu/gpu.ts";
import { areAllReady, type Program } from "../gpu/program.ts";
import { picture, read, targetOf } from "../gpu/target.ts";
import { UNITS } from "../glsl/units.ts";
import { Marks, placed } from "./marks.ts";
import { PROBE, SHOW } from "./shaders.ts";
import { chainOf, isColour, type Lack, type Look, type MarksData, type Painted, type Sheet, type Texel } from "./sheet.ts";
import { finestOf, heldAt, lackOf, Store, type Held } from "./store.ts";

const READS = { sheet: UNITS.own, made: UNITS.own + 1, painted: UNITS.own + 2 };

/** What one context holds. */
type On = {
  readonly gpu: Gpu;
  readonly store: Store;
  readonly marked: Marks;
  readonly show: Program;
  readonly probe: Program;
  readonly one: { readonly colour: WebGLTexture; readonly target: WebGLFramebuffer };
};
type Over = { readonly texture: WebGLTexture; readonly level: number; readonly width: number; readonly height: number };

/**
 * A canvas that shows one texture flat: any channel, any level, at any size, in the format its file stores. It draws
 * from the levels it has been handed so far, so a large file is read only as far as the view needs.
 */
export class FlatViewer {
  private readonly gl: WebGL2RenderingContext;
  private on: On | null;
  private readonly ended = new AbortController();
  private readonly again = new Set<() => void>();
  private shown: Held | null = null;
  private look: Look | null = null;
  private over: Over | null = null;
  private asked = 0;

  /** Throws a `ScenaError` where there is no WebGL2. The canvas's `width` and `height` are the caller's to set. */
  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, premultipliedAlpha: true });
    if (!gl) throw new ScenaError("This browser has no WebGL2, which Scena draws with.");
    // A canvas gives back the context it had, even one the GPU let go of, which then fails without a word.
    if (gl.isContextLost()) throw new ScenaError("The GPU let go of this canvas. Another one can be drawn on.");
    this.gl = gl;
    this.on = made(gl);
    const { signal } = this.ended;
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.on = this.shown = this.over = null;
    }, { signal });
    canvas.addEventListener("webglcontextrestored", () => {
      this.on = made(gl);
      for (const then of this.again) then();
      this.changed();
    }, { signal });
  }

  /** Call `then` when the GPU let go of everything and is back: hand over the sheet, its levels and marks again. */
  restored(then: () => void): () => void {
    this.again.add(then);
    return () => void this.again.delete(then);
  }

  /** Settled once it can draw; refused where it never will. */
  async ready(): Promise<void> {
    while (!this.ended.signal.aborted) {
      if (this.on) {
        const { gpu, show, probe, marked } = this.on;
        gpu.settle();
        if (areAllReady([show, probe, ...marked.programs])) return;
      }
      await new Promise((then) => setTimeout(then, 4));
    }
    throw new ScenaError("The viewer was let go of.");
  }

  /** Whether this GPU has textures as large as `sheet`. */
  fits(sheet: Sheet): boolean {
    return this.on?.store.fits(sheet) ?? true;
  }

  /** Show the sheet of this name, with the levels it was handed before; a new one waits for `levels`. */
  sheet(name: string, sheet: Sheet): void {
    this.paint(null);
    // The one shown is let go of first, or one too large for the GPU would leave it half shown.
    this.shown = null;
    this.shown = this.on?.store.take(name, sheet) ?? null;
    this.changed();
  }

  /** Show nothing. The sheets handed over are kept. */
  clear(): void {
    this.shown = null;
    this.changed();
  }

  /** What to hand over before `level` of the sheet shown can be drawn; null for nothing. */
  lacks(level: number): Lack | null {
    return this.shown && lackOf(this.shown, level);
  }

  /** Hand over what a `Lack` asked for: its levels from the largest, laid end to end. */
  levels(of: Lack["of"], from: number, data: Uint8Array): void {
    if (!this.shown || !this.on) return;
    const { store } = this.on;
    if (of === "made") store.made(this.shown, from, data);
    else store.levels(this.shown, from, data);
    this.changed();
  }

  /**
   * Draw a level in place of the sheet's own until another is given, or null for the sheet as it is. With a `region`,
   * only that much of the level painted before is written. Whether it is shown.
   */
  paint(painted: Painted | null): boolean {
    this.changed();
    if (!this.on) return false;
    const { on: { gpu }, gl } = this;
    if (!painted || !this.shown) {
      if (this.over) gpu.forget(this.over.texture);
      this.over = null;
      return false;
    }
    const { sheet } = this.shown;
    const { level, data } = painted;
    const [width, height] = sideOf(sheet.width, sheet.height, level);
    const region = painted.region ?? { x: 0, y: 0, width, height };
    const same = this.over?.level === level && this.over.width === width && this.over.height === height;
    if (region.x < 0 || region.y < 0 || region.x + region.width > width || region.y + region.height > height || data.length < region.width * region.height * 4) return false;
    if (painted.region && !same) return false;
    if (!same) {
      if (this.over) gpu.forget(this.over.texture);
      const texture = picture(gpu, isColour(sheet) ? gl.SRGB8_ALPHA8 : gl.RGBA8, width, height, gl.LINEAR);
      this.over = { texture, level, width, height };
    }
    if (region.width === 0 || region.height === 0) return true;
    gpu.edit(this.over!.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, region.x, region.y, region.width, region.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return true;
  }

  /** Hold how a mesh lies on the sheets, drawn as each look asks; null for none. */
  marks(data: MarksData | null): void {
    this.on?.marked.hold(data);
    this.changed();
  }

  /** Show `look` on the next animation frame. */
  view(look: Look): void {
    this.look = look;
    this.changed();
  }

  /** Draw again on the next animation frame, as after the canvas took another size. */
  changed(): void {
    if (this.asked === 0) this.asked = requestAnimationFrame(() => this.draw());
  }

  /** Draw now. False, and the canvas left as it was, while what it draws with is still compiling: it is drawn once that is done. */
  draw(): boolean {
    cancelAnimationFrame(this.asked);
    this.asked = 0;
    if (!this.on) return false;
    const { on: { gpu, show, marked }, gl, look, shown } = this;
    gpu.settle();
    if (!areAllReady([show, ...(look?.marks ? marked.programs : [])])) {
      this.changed();
      return false;
    }
    const { width, height } = this.canvas;
    gpu.onto(null, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!shown || !look || finestOf(shown) >= chainOf(shown.sheet)) return true;
    const { sheet } = shown;
    const at = { size: [sheet.width, sheet.height], canvas: [width, height], centre: look.centre, scale: look.scale } as const;
    bind(gpu, show, shown, this.over);
    placed(show, at);
    show.int("level", look.level ?? -1);
    show.int("channel", look.channel ?? -1);
    show.int("checker", look.checker ? 1 : 0);
    show.int("categories", look.categories ? 1 : 0);
    show.int("single", sheet.format === "r8" || sheet.format === "bc4" ? 1 : 0);
    gpu.cover(show);
    if (look.marks) marked.draw(look.marks, at);
    return true;
  }

  /** The texel under a pixel of the canvas, at the level shown there; `beneath` reads the sheet under what is painted. */
  async texel(px: number, py: number, beneath = false): Promise<Texel | null> {
    await this.ready();
    const { on, look, shown, over } = this;
    if (!on || !shown || !look || finestOf(shown) >= chainOf(shown.sheet)) return null;
    const { gpu, probe, one } = on;
    const { sheet } = shown;
    const x = look.centre[0] + (px + 0.5 - this.canvas.width / 2) * look.scale;
    const y = look.centre[1] + (py + 0.5 - this.canvas.height / 2) * look.scale;
    if (x < 0 || y < 0 || x >= sheet.width || y >= sheet.height) return null;
    const drawn = over && !beneath ? over.level : (look.level ?? Math.round(Math.log2(Math.max(look.scale, 1))));
    const level = over && !beneath ? drawn : heldAt(shown, drawn);
    bind(gpu, probe, shown, beneath ? null : over);
    probe.vec2("size", sheet.width, sheet.height);
    probe.vec2("at", x, y);
    probe.int("level", level);
    gpu.onto(one.target, 1, 1);
    gpu.cover(probe);
    const pixel = read(gpu.gl, 0, 0, 1, 1);
    gpu.onto(null, this.canvas.width, this.canvas.height);
    const values = await pixel;
    if (!values) return null;
    const each = 2 ** level;
    return { x: Math.floor(x / each) * each, y: Math.floor(y / each) * each, level, values: [values[0], values[1], values[2], values[3]] };
  }

  /** Let go of everything on the GPU. */
  dispose(): void {
    cancelAnimationFrame(this.asked);
    this.ended.abort();
    if (!this.on) return;
    const { gpu, store, marked, show, probe, one } = this.on;
    if (this.over) gpu.forget(this.over.texture);
    gpu.gl.deleteFramebuffer(one.target);
    gpu.forget(one.colour);
    store.dispose();
    marked.dispose();
    gpu.drop(show);
    gpu.drop(probe);
    gpu.dispose();
    this.on = this.shown = this.over = null;
  }
}

function made(gl: WebGL2RenderingContext): On {
  const gpu = new Gpu(gl);
  const colour = picture(gpu, gl.RGBA8, 1, 1, gl.NEAREST);
  return {
    gpu,
    store: new Store(gpu),
    marked: new Marks(gpu),
    show: gpu.compile(covering("The flat view", SHOW, READS)),
    probe: gpu.compile(covering("The flat view's probe", PROBE, READS)),
    one: { colour, target: targetOf(gpu, colour) },
  };
}

function bind(gpu: Gpu, program: Program, { sheet, stored, own, made }: Held, over: Over | null): void {
  gpu.use(program);
  gpu.bind(READS.sheet, own.texture);
  gpu.bind(READS.made, made?.texture ?? own.texture);
  gpu.bind(READS.painted, over?.texture ?? own.texture);
  const chain = chainOf(sheet);
  program.ivec4("levels", own.base, sheet.levels, made?.base ?? chain, chain);
  program.int("painted_level", over?.level ?? -1);
  program.int("srgb", isColour(sheet) ? 1 : 0);
  // Bytes handed over decoded are in their own order already.
  program.int("swapped", stored.format === "bgra8" ? 1 : 0);
}
