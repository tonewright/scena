import { Context, disposed } from "../gpu/context.ts";
import { Idle } from "../gpu/idle.ts";
import { sideOf, storedAs } from "../gpu/formats.ts";
import { covering, Gpu } from "../gpu/gpu.ts";
import { areAllReady, type Program } from "../gpu/program.ts";
import { picture, read, targetOf } from "../gpu/target.ts";
import { UNITS } from "../glsl/units.ts";
import { Marks, placed } from "./marks.ts";
import { PROBE, SHOW } from "./shaders.ts";
import { chainOf, isColour, type Lack, type Look, type MarksData, type Painted, type Sheet, type Texel } from "./sheet.ts";
import { finestOf, heldAt, lackOf, Store, type Held } from "./store.ts";

const READS = { sheet: UNITS.own, made: UNITS.own + 1, painted: UNITS.own + 2 };

/** What one WebGL context holds. */
type On = {
  readonly gpu: Gpu;
  readonly store: Store;
  readonly marked: Marks;
  readonly show: Program;
  readonly probe: Program;
  readonly one: { readonly colour: WebGLTexture; readonly target: WebGLFramebuffer };
};
type Over = { readonly texture: WebGLTexture; readonly level: number; readonly width: number; readonly height: number };

// A sheet freed must be read from its file again, so those shown earlier are kept through a longer pause.
const IDLE_MS = 30_000;

/**
 * Shows one texture flat on a canvas. Call `sheet` to choose the texture, `view` to choose the part shown, and `lacks`
 * to learn which levels to pass to `levels`. Until they arrive it draws with the levels it has. Call `dispose` when you
 * are done with it, or its memory stays in use.
 */
export class FlatViewer {
  private readonly context: Context;
  private readonly idle: Idle;
  private on: On | null;
  private shown: Held | null = null;
  private look: Look | null = null;
  private over: Over | null = null;
  private asked = 0;

  /** Throws a `ScenaError` without WebGL2. You set the canvas's `width` and `height`. */
  constructor(readonly canvas: HTMLCanvasElement) {
    this.context = new Context(canvas);
    this.on = made(this.context.gl);
    // Made after what may throw, because it listens to the page until disposed.
    this.idle = new Idle(IDLE_MS, () => {
      this.on?.store.keep(this.shown, 0);
      this.context.gl.flush();
    });
    this.context.watch(() => {
      this.on = this.shown = this.over = null;
    }, () => {
      this.on = made(this.context.gl);
      this.changed();
    });
  }

  /**
   * Call `then` when a lost WebGL context is restored: pass the sheet, its levels and marks again. Returns a function
   * that stops it.
   */
  restored(then: () => void): () => void {
    return this.context.restored(then);
  }

  /** Resolves once it can draw. Rejects if it never can. */
  async ready(): Promise<void> {
    while (!this.context.isDisposed) {
      if (this.on) {
        const { gpu, show, probe, marked } = this.on;
        gpu.settle();
        if (areAllReady([show, probe, ...marked.programs])) return;
      }
      await new Promise((then) => setTimeout(then, 4));
    }
    throw disposed();
  }

  /** Whether this GPU supports textures as large as `sheet`. */
  fits(sheet: Sheet): boolean {
    return this.on?.store.fits(sheet) ?? true;
  }

  /** Show the sheet of this name with any levels it still has. A new one needs `levels`. */
  sheet(name: string, sheet: Sheet): void {
    this.paint(null);
    // Remove the sheet shown first. Otherwise one too large for the GPU would leave it half shown.
    this.shown = null;
    this.shown = this.on?.store.take(name, sheet) ?? null;
    this.changed();
  }

  /** Show nothing. */
  clear(): void {
    this.paint(null);
    this.shown = null;
    this.on?.store.keep(null);
    this.changed();
  }

  /** What to pass before `level` can be drawn; null if nothing. */
  lacks(level: number): Lack | null {
    return this.shown && lackOf(this.shown, level);
  }

  /** Pass the levels a `Lack` asked for, largest first, one after another. */
  levels(of: Lack["of"], from: number, data: Uint8Array): void {
    if (!this.shown || !this.on) return;
    const { store } = this.on;
    if (of === "made") store.made(this.shown, from, data);
    else store.levels(this.shown, from, data);
    this.changed();
  }

  /**
   * Draw this level instead of the sheet until called again; null shows the sheet. With `region`, only that part of the
   * level painted before is updated. Returns whether it is shown.
   */
  paint(painted: Painted | null): boolean {
    this.changed();
    if (!this.on) return false;
    const { gpu } = this.on;
    const { gl } = gpu;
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
      const texture = picture(gpu, storedAs(gl, "rgba8", isColour(sheet)), width, height, gl.LINEAR);
      this.over = { texture, level, width, height };
    }
    if (region.width === 0 || region.height === 0) return true;
    gpu.edit(this.over!.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, region.x, region.y, region.width, region.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return true;
  }

  /** Set how a mesh lies on the sheet; `Look.marks` chooses what is drawn. Null for none. */
  marks(data: MarksData | null): void {
    this.on?.marked.hold(data);
    this.changed();
  }

  /** Show `look` on the next animation frame. */
  view(look: Look): void {
    this.look = look;
    this.changed();
  }

  /** Redraw on the next animation frame, for example after resizing the canvas. */
  changed(): void {
    this.idle.busy();
    if (this.asked === 0) this.asked = requestAnimationFrame(() => this.draw());
  }

  /** Draw now. Returns false and keeps the old picture while shaders compile; it is drawn when they are ready. */
  draw(): boolean {
    cancelAnimationFrame(this.asked);
    this.asked = 0;
    if (!this.on) return false;
    const { on: { gpu, show, marked }, look, shown } = this;
    const { gl } = gpu;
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

  /** The texel under a canvas pixel, at the level shown there. `beneath` reads the sheet below what is painted. */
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

  /**
   * Free all GPU resources. If the canvas is not in the page its WebGL context is lost too, and the canvas cannot be
   * reused.
   */
  dispose(): void {
    cancelAnimationFrame(this.asked);
    this.idle.dispose();
    if (this.on) {
      const { gpu, store, marked, show, probe, one } = this.on;
      if (this.over) gpu.forget(this.over.texture);
      gpu.gl.deleteFramebuffer(one.target);
      gpu.forget(one.colour);
      store.dispose();
      marked.dispose();
      gpu.drop(show);
      gpu.drop(probe);
      gpu.dispose();
    }
    this.on = this.shown = this.over = null;
    this.context.dispose();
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
  // Decoded levels are already in RGBA order.
  program.int("swapped", stored.format === "bgra8" ? 1 : 0);
}
