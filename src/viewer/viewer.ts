import { ScenaError } from "../contract/error.ts";
import type { Draw, Frame } from "../contract/frame.ts";
import type { Key, KeyRun, Mesh } from "../contract/mesh.ts";
import type { Shading } from "../contract/shading.ts";
import type { Format, Rect, Texture } from "../contract/texture.ts";
import { Geometry } from "../gpu/geometry.ts";
import { around, type Box } from "../math/box.ts";
import { apply, invert, multiply, type Mat4 } from "../math/matrix.ts";
import { unit, type Vec3 } from "../math/vector.ts";
import { Loop } from "./loop.ts";
import { Renderer, type Buffer } from "./renderer.ts";

/** How a viewer is opened. */
export type Options = {
  /** The shadings a frame may wear from the start. */
  readonly shadings?: readonly Shading[];
  /** Pixels drawn for each CSS pixel a side: 2 where left out, whatever the screen, as it is what smooths a shadow's edge. 1 costs a third less. */
  readonly scale?: number;
  /** The most pixels drawn: on a larger canvas `scale` gives way. 4.2 million where left out. */
  readonly most?: number;
};

/** What a frame is asked for. */
export type View = {
  /** The time, in milliseconds. */
  readonly now: number;
  /** The canvas's size in CSS pixels, and its width over its height. */
  readonly width: number;
  readonly height: number;
  readonly aspect: number;
};

/** A line from the eye through a point of the canvas, in a mesh's own numbers. */
export type Ray = { readonly from: Vec3; readonly along: Vec3 };

/** A picture as a file keeps it, and as `ImageData` takes it: RGBA from the top row down. */
export type Picture = { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray<ArrayBuffer> };

/** A mesh by its name, or as a draw stands it. */
export type Stood = string | Pick<Draw, "mesh" | "place">;

/** What a frame names and the viewer does not hold. */
export type Missing = { readonly meshes: readonly string[]; readonly textures: readonly string[]; readonly shadings: readonly string[] };

type Waiting = { readonly names: readonly string[]; readonly all: boolean; readonly done: () => void; readonly failed: (why: unknown) => void };

/**
 * A canvas that draws textured models. Meshes, textures and shadings are handed over once, by name; each frame then
 * says whole what is drawn, in what, from where and in what light.
 */
export class Viewer {
  private readonly gl: WebGL2RenderingContext;
  private renderer: Renderer | null;
  private readonly shadings = new Map<string, Shading>();
  private readonly loop = new Loop((now) => this.next(now));
  private readonly watching: ResizeObserver;
  private readonly ended = new AbortController();
  private readonly scale: number;
  private readonly most: number;
  private source: ((view: View) => Frame | null) | null = null;
  private readonly after = new Set<() => void>();
  private readonly again = new Set<() => void>();
  private waiting: Waiting[] = [];
  private polling: ReturnType<typeof setTimeout> | null = null;
  /** The last frame asked for could not be drawn yet. */
  private owed = false;
  /** The frame on the canvas, and the last one handed to `draw`. */
  private seen: Frame | null = null;
  private given: Frame | null = null;
  private readonly told = new Set<ScenaError>();
  private gone = false;
  private size = { width: 0, height: 0 };

  /** Throws a `ScenaError` where there is no WebGL2. Answers at once: what must compile does so beside the page. The canvas is as large as CSS makes it. */
  constructor(readonly canvas: HTMLCanvasElement, { shadings = [], scale = 2, most = 4_200_000 }: Options = {}) {
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, premultipliedAlpha: true });
    if (!gl) throw new ScenaError("This browser has no WebGL2, which Scena draws with.");
    // A canvas gives back the context it had, even one the GPU let go of, which then fails without a word.
    if (gl.isContextLost()) throw new ScenaError("The GPU let go of this canvas. Another one can be drawn on.");
    this.gl = gl;
    this.scale = scale;
    this.most = most;
    for (const one of shadings) this.shadings.set(one.name, one);
    this.renderer = new Renderer(gl, this.shadings.values());
    this.poll();

    const { signal } = this.ended;
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.renderer = null;
    }, { signal });
    canvas.addEventListener("webglcontextrestored", () => {
      this.renderer = new Renderer(gl, this.shadings.values());
      this.seen = null;
      this.poll();
      for (const then of this.again) then();
      this.changed();
    }, { signal });
    this.measure();
    this.watching = new ResizeObserver(() => {
      // Drawn at once: a canvas given another size is blank until it is.
      if (this.measure() || this.owed) this.next(performance.now());
    });
    this.watching.observe(canvas);
  }

  /** Hold a mesh, in place of the one of that name; its keys go with it. */
  mesh(name: string, mesh: Mesh): void {
    this.renderer?.hold(name, new Geometry(this.renderer.gpu, name, mesh));
    this.changed();
  }

  /** The shape keys of a held mesh, in place of those it had. Their arrays are copied. */
  keys(mesh: string, keys: readonly Key[]): void {
    this.geometry(mesh)?.keys(keys);
    this.changed();
  }

  /** Write a run of one key's moves again, as a simulation does each step. */
  rewrite(mesh: string, name: string, run: KeyRun): void {
    this.geometry(mesh)?.key(name, run);
    this.changed();
  }

  /** Hold a texture, in place of the one of that name. */
  texture(name: string, texture: Texture): void {
    this.renderer?.textures.put(name, texture);
    this.changed();
  }

  /** Write a rectangle of a held `rgba8` texture again, as a brush does. */
  texels(name: string, rect: Rect, data: Uint8Array): void {
    this.renderer?.textures.write(name, rect, data);
    this.changed();
  }

  /** Hold a shading and start it compiling. One of the same name is worn until this one is ready. */
  shading(shading: Shading): void {
    this.renderer?.surfaces.hold(shading);
    this.shadings.set(shading.name, shading);
    this.poll();
    this.changed();
  }

  /** Let go of meshes and textures. */
  drop({ meshes = [], textures = [] }: { readonly meshes?: Iterable<string>; readonly textures?: Iterable<string> }): void {
    for (const name of meshes) this.renderer?.drop(name);
    for (const name of textures) this.renderer?.textures.drop(name);
    this.changed();
  }

  /** The texture formats this GPU takes as they are. */
  get formats(): readonly Format[] {
    return this.renderer?.textures.formats ?? ["rgba8"];
  }

  /** Where frames come from: asked when one is due, and answered with null to leave the picture as it is. */
  frames(source: (view: View) => Frame | null): void {
    this.source = source;
    this.changed();
  }

  /** Something a frame says has changed: one is drawn on the next animation frame, however often this is called. */
  changed(): void {
    this.loop.ask();
  }

  /** Draw a frame now and once each `ms`, with `step` run before each, until the stop it answers is called. */
  every(ms: number, step: (now: number) => void): () => void {
    return this.loop.every(ms, step);
  }

  /** Call `then` after each frame drawn, until the stop it answers is called. */
  drawn(then: () => void): () => void {
    this.after.add(then);
    return () => void this.after.delete(then);
  }

  /** Call `then` when the GPU let go of everything and is back: hand over meshes and textures again. Shadings are kept. */
  restored(then: () => void): () => void {
    this.again.add(then);
    return () => void this.again.delete(then);
  }

  /** Settled once every shading named can draw, or all of them, and every texture is made; refused with what the driver said where one cannot. */
  ready(names: readonly string[] = [...this.shadings.keys()]): Promise<void> {
    return this.once(names, false);
  }

  /** What `frame` names that is not held: a mesh is left out of the picture, a texture reads as none, a shading throws. */
  missing({ draws }: Frame): Missing {
    const { renderer } = this;
    const not = (names: Iterable<string | undefined>, held: (name: string) => boolean) => [...new Set(names)].filter((name): name is string => name !== undefined && !held(name));
    return {
      meshes: not(draws.map(({ mesh }) => mesh), (name) => renderer?.meshes.has(name) ?? false),
      textures: not(draws.flatMap(({ material: { base, cut, textures = {} } }) => [base, cut, ...Object.values(textures)]), (name) => renderer?.textures.has(name) ?? false),
      shadings: not(draws.map(({ material }) => material.shading), (name) => this.shadings.has(name)),
    };
  }

  /**
   * Draw `frame` now, for a page that has no `frames`. False, with the picture left as it was, while something it wears
   * is still compiling: it is drawn once that is done.
   */
  draw(frame: Frame): boolean {
    const drawn = this.drawNow(frame);
    this.given = frame;
    this.owed = !drawn;
    return drawn;
  }

  /** The `id` of the draw under a point of the last frame, in CSS pixels from the canvas's top left; null for none. */
  async pick(x: number, y: number): Promise<number | null> {
    if (!this.renderer || !this.seen) return null;
    if (!this.renderer.isReady(true)) await this.once([], true);
    const { scale } = this.buffer();
    return this.renderer?.pick(Math.floor((x + 0.5) * scale), Math.floor((y + 0.5) * scale)) ?? null;
  }

  /** The line through a point of the last frame, in CSS pixels from the top left, in a mesh's own numbers; null before a frame. */
  ray(mesh: Stood, x: number, y: number): Ray | null {
    const seen = this.through(mesh);
    const back = seen && invert(seen);
    if (!back) return null;
    const { width, height } = this.size;
    const at = (depth: number): Vec3 => {
      const [px, py, pz, w] = apply(back, [(x / width) * 2 - 1, 1 - (y / height) * 2, depth]);
      return [px / w, py / w, pz / w];
    };
    const [from, to] = [at(-1), at(1)];
    return { from, along: unit([to[0] - from[0], to[1] - from[1], to[2] - from[2]]) };
  }

  /** Where a point of a mesh's own numbers is in the last frame, in CSS pixels from the top left; null behind the eye. */
  project(mesh: Stood, point: Vec3): readonly [number, number] | null {
    const seen = this.through(mesh);
    if (!seen) return null;
    const [x, y, , w] = apply(seen, point);
    return w > 1e-6 ? [((x / w + 1) / 2) * this.size.width, ((1 - y / w) / 2) * this.size.height] : null;
  }

  /** The box round meshes at rest, or round draws where they stand, for a camera to frame; null where none is held. */
  box(...of: readonly Stood[]): Box | null {
    return around(of.flatMap((one) => {
      const { mesh, place } = stoodAs(one);
      const held = this.renderer?.meshes.get(mesh);
      return held ? [held.boxAt(place)] : [];
    }));
  }

  /** What is drawn now, as pixels at the size the canvas is drawn at: waits for what it wears to compile. Null where there is nothing to draw. */
  async capture(): Promise<Picture | null> {
    const frame = this.source?.(this.view(performance.now())) ?? this.given ?? this.seen;
    if (!frame) return null;
    if (!this.drawNow(frame)) {
      await this.once([...new Set(frame.draws.map(({ material }) => material.shading))], true);
      if (!this.drawNow(frame)) return null;
    }
    const { width, height } = this.buffer();
    const pixels = await this.renderer?.pixels(this.buffer());
    if (!pixels) return null;
    const data = new Uint8ClampedArray(pixels.length);
    for (let row = 0; row < height; row++) data.set(pixels.subarray(row * width * 4, (row + 1) * width * 4), (height - 1 - row) * width * 4);
    // The canvas holds colour times alpha, as the page takes it; a picture's file does not. A glow is colour with less
    // alpha than it, which no file can say, so it takes as much as it is bright.
    for (let at = 0; at < data.length; at += 4) {
      const alpha = (data[at + 3] = Math.max(data[at], data[at + 1], data[at + 2], data[at + 3]));
      if (alpha === 0 || alpha === 255) continue;
      for (let channel = at; channel < at + 3; channel++) data[channel] = (data[channel] * 255) / alpha;
    }
    return { width, height, data };
  }

  /** Let go of the GPU. The canvas can be drawn on again only while it stays in the page. */
  dispose(): void {
    this.gone = true;
    this.loop.stop();
    this.watching.disconnect();
    this.ended.abort();
    if (this.polling !== null) clearTimeout(this.polling);
    for (const { failed } of this.waiting) failed(new ScenaError("The viewer was let go of."));
    this.waiting = [];
    this.renderer?.dispose();
    this.renderer = null;
    this.source = null;
    if (!this.canvas.isConnected) this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  private drawNow(frame: Frame): boolean {
    const { renderer } = this;
    if (!renderer || this.gl.isContextLost() || this.size.width === 0 || this.size.height === 0) return false;
    if (!renderer.draw(frame, this.buffer())) return false;
    this.seen = frame;
    for (const then of this.after) then();
    return true;
  }

  private next(now: number): void {
    const frame = this.source ? this.source(this.view(now)) : (this.given ?? this.seen);
    this.owed = false;
    if (frame) this.owed = !this.drawNow(frame);
  }

  private view(now: number): View {
    const { width, height } = this.size;
    return { now, width, height, aspect: height > 0 ? width / height : 1 };
  }

  private geometry(name: string): Geometry | null {
    if (!this.renderer) return null;
    const mesh = this.renderer.meshes.get(name);
    if (!mesh) throw new ScenaError(`No mesh is held as ${name}.`);
    return mesh;
  }

  /** A mesh's own numbers to the last frame's picture. */
  private through(of: Stood): Mat4 | null {
    const { mesh, place } = stoodAs(of);
    const held = this.renderer?.meshes.get(mesh);
    if (!held || !this.seen || this.size.width === 0) return null;
    const { view, projection } = this.seen.camera;
    return multiply(multiply(projection, view), place ? multiply(held.stands, place) : held.stands);
  }

  private buffer(): Buffer {
    const { width, height } = this.size;
    const scale = Math.min(this.scale, Math.sqrt(this.most / Math.max(1, width * height)));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
  }

  /** Match the drawing buffer to the canvas; whether it was another size. */
  private measure(): boolean {
    const { canvas } = this;
    this.size = { width: canvas.clientWidth, height: canvas.clientHeight };
    if (this.size.width === 0 || this.size.height === 0) return false;
    const { width, height } = this.buffer();
    if (canvas.width === width && canvas.height === height) return false;
    canvas.width = width;
    canvas.height = height;
    if (canvas.clientWidth !== this.size.width || canvas.clientHeight !== this.size.height) {
      // No CSS says how large it is, so its own pixels do, and would grow with each measure.
      canvas.style.width = `${this.size.width}px`;
      canvas.style.height = `${this.size.height}px`;
    }
    return true;
  }

  private once(names: readonly string[], all: boolean): Promise<void> {
    return new Promise((done, failed) => {
      if (this.gone) return failed(new ScenaError("The viewer was let go of."));
      this.waiting.push({ names, all, done, failed });
      this.answer();
    });
  }

  /** Take up what the driver has compiled, until it is done with all of it. */
  private poll(): void {
    if (this.polling !== null) return;
    this.polling = setTimeout(() => {
      this.polling = null;
      if (!this.renderer) return;
      const compiling = this.renderer.settle();
      this.answer();
      // Said once each, as what it was to replace goes on being worn and nothing on screen tells.
      for (const why of this.renderer.surfaces.failures()) {
        if (!this.told.has(why)) console.error(why.message);
        this.told.add(why);
      }
      if (this.owed || this.renderer.surfaces.hasHeir()) this.changed();
      if (compiling) this.poll();
    }, 4);
  }

  private answer(): void {
    const { renderer } = this;
    if (!renderer) return;
    this.waiting = this.waiting.filter(({ names, all, done, failed }) => {
      try {
        if (!names.every((name) => renderer.surfaces.isReady(name)) || !renderer.isReady(all)) return true;
        done();
      } catch (why) {
        this.told.add(why as ScenaError);
        failed(why);
      }
      return false;
    });
  }
}

function stoodAs(of: Stood): Pick<Draw, "mesh" | "place"> {
  return typeof of === "string" ? { mesh: of } : of;
}
