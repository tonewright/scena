import type { Placement } from "../contract/placement.ts";
import { ScenaError } from "../contract/error.ts";
import type { Draw, Frame } from "../contract/frame.ts";
import type { Key, KeyRun, Mesh } from "../contract/mesh.ts";
import { texturesOf, type Shading } from "../contract/shading.ts";
import type { Format, Rect, Texture } from "../contract/texture.ts";
import { Context, disposed } from "../gpu/context.ts";
import { Geometry } from "../gpu/geometry.ts";
import { Idle } from "../gpu/idle.ts";
import { upright } from "../gpu/target.ts";
import { around, type Box } from "../math/box.ts";
import { apply, invert, multiply, type Mat4 } from "../math/matrix.ts";
import { unit, type Vec3 } from "../math/vector.ts";
import { Loop } from "./loop.ts";
import { Renderer, type Buffer } from "./renderer.ts";

const DEFAULT_PIXEL_BUDGET = 4_200_000;
const COMPILE_POLL_MS = 4;

/** Options for a new `Viewer`. */
export type Options = {
  /** Shadings to add at once. */
  readonly shadings?: readonly Shading[];
  /**
   * Positive finite pixels drawn per CSS pixel along each side, 2 by default. The screen's pixel ratio is not used. 2 smooths shadow
   * edges; 1 is faster.
   */
  readonly scale?: number;
  /** Positive integer pixel budget, 4.2 million by default. On a larger canvas `scale` is reduced. */
  readonly most?: number;
};

/** The time and canvas size a frame is made for. */
export type View = {
  /** The time, in milliseconds. */
  readonly now: number;
  /** The canvas's size in CSS pixels, and its width over its height. */
  readonly width: number;
  readonly height: number;
  readonly aspect: number;
};

/** A line from the camera through a point of the canvas, in a mesh's own space. */
export type Ray = { readonly from: Vec3; readonly along: Vec3 };

/** Pixels for `ImageData`: RGBA, top row first, alpha not premultiplied. */
export type Picture = { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray<ArrayBuffer> };

/** A mesh by name, or a mesh with the `place` of a draw. */
export type Target = string | Pick<Draw, "mesh" | "place">;

/** Names in a frame that the viewer does not have. */
export type Missing = { readonly meshes: readonly string[]; readonly textures: readonly string[]; readonly shadings: readonly string[] };

// Making the buffers again makes one frame late, so they are kept through a short pause.
const IDLE_MS = 2_000;

/**
 * What a caller waits for: shadings by name, the passes, `all` or those most frames need, and the textures `hasTextures`
 * checks.
 */
type Waiting = { readonly names: readonly string[]; readonly all: boolean; readonly hasTextures: (renderer: Renderer) => boolean; readonly done: () => void; readonly failed: (why: unknown) => void };

/**
 * Draws textured models on a canvas. Add meshes, textures and shadings once, by name. Each frame then describes
 * everything to draw. Call `dispose` when you are done with it, or its memory stays in use.
 */
export class Viewer<C extends HTMLCanvasElement | OffscreenCanvas = HTMLCanvasElement> {
  private readonly context: Context;
  private renderer: Renderer | null;
  private readonly shadings = new Map<string, Shading>();
  private readonly loop = new Loop((now) => this.next(now));
  private readonly idle: Idle;
  private readonly watching?: ResizeObserver;
  private readonly scale: number;
  private readonly most: number;
  private source: ((view: View) => Frame | null) | null = null;
  private readonly after = new Set<() => void>();
  private waiting: Waiting[] = [];
  private polling: ReturnType<typeof setTimeout> | null = null;
  /** The last frame asked for could not be drawn yet. */
  private owed = false;
  /** The frame on the canvas, and the last one handed to `draw`. */
  private seen: Frame | null = null;
  private given: Frame | null = null;
  private readonly told = new WeakSet<ScenaError>();
  private size = { width: 0, height: 0 };

  /**
   * Throws a `ScenaError` for invalid sizing or without WebGL2 and float render targets. Returns before shaders have compiled. CSS sets the
   * canvas's size.
   */
  constructor(readonly canvas: C, { shadings = [], scale = 2, most = DEFAULT_PIXEL_BUDGET }: Options = {}) {
    if (!Number.isFinite(scale) || scale <= 0) throw new ScenaError("Scale must be finite and positive.", { code: "INVALID_SIZE" });
    if (!Number.isSafeInteger(most) || most < 1) throw new ScenaError("Pixel budget must be a positive integer.", { code: "INVALID_SIZE" });
    this.context = new Context(canvas);
    this.scale = scale;
    this.most = most;
    for (const one of shadings) this.shadings.set(one.name, one);
    this.renderer = new Renderer(this.context.gl, this.shadings.values());
    // Made after what may throw, because it listens to the page until disposed.
    this.idle = new Idle(IDLE_MS, () => this.renderer?.rest());
    this.poll();
    this.context.watch(() => {
      this.renderer = null;
    }, () => {
      this.renderer = new Renderer(this.context.gl, this.shadings.values());
      this.seen = null;
      this.poll();
      this.changed();
    });
    if (!("clientWidth" in canvas)) return;
    this.measure(canvas);
    this.watching = new ResizeObserver(() => {
      // Drawn at once, because a resized canvas is blank until it is.
      const resized = this.measure(canvas);
      const drawn = (resized || this.owed) && this.next(performance.now());
      if (resized && !drawn && this.seen) this.drawNow(this.seen);
    });
    this.watching.observe(canvas);
  }

  /**
   * Add a mesh, replacing any of that name and its shape keys. Throws a `ScenaError` if an array has the wrong length.
   */
  mesh(name: string, mesh: Mesh): void {
    this.renderer?.hold(name, new Geometry(this.renderer.gpu, name, mesh));
    this.changed();
  }

  /**
   * Set a mesh's shape keys, replacing the ones it had. The arrays are copied. Throws a `ScenaError` if one has the
   * wrong length.
   */
  keys(mesh: string, keys: readonly Key[]): void {
    this.geometry(mesh)?.keys(keys);
    this.changed();
  }

  /** Overwrite a range of one key's deltas, for example on each simulation step. */
  rewrite(mesh: string, name: string, run: KeyRun): void {
    this.geometry(mesh)?.key(name, run);
    this.changed();
  }

  /**
   * Add a texture, replacing any of that name. Large new ones are uploaded a part at a time so that the page keeps
   * responding, and a frame that uses one waits for it: await `ready()` before changing `data`. A replacement is
   * uploaded at once. Throws a `ScenaError` for a format this GPU lacks, an invalid size or too little data.
   */
  texture(name: string, texture: Texture): void {
    this.renderer?.textures.put(name, texture);
    this.poll();
    this.changed();
  }

  /** Overwrite a rectangle of an `rgba8` texture, for example while painting. */
  texels(name: string, rect: Rect, data: Uint8Array): void {
    this.renderer?.textures.write(name, rect, data);
    this.changed();
  }

  /** Add a shading and start compiling it. A compiled one of the same name stays in use until it is ready. */
  shading(shading: Shading): void {
    this.renderer?.surfaces.hold(shading);
    this.shadings.set(shading.name, shading);
    this.poll();
    this.changed();
  }

  /** Remove meshes and textures. */
  drop({ meshes = [], textures = [] }: { readonly meshes?: Iterable<string>; readonly textures?: Iterable<string> }): void {
    for (const name of meshes) this.renderer?.drop(name);
    for (const name of textures) this.renderer?.textures.drop(name);
    this.changed();
  }

  /** The texture formats this GPU can read without conversion. */
  get formats(): readonly Format[] {
    return this.renderer?.textures.formats ?? ["rgba8"];
  }

  /** Set the function that makes each frame. Return null from it to leave the picture unchanged. */
  frames(source: (view: View) => Frame | null): void {
    this.source = source;
    this.changed();
  }

  /** Redraw on the next animation frame. Repeated calls draw once. */
  changed(): void {
    this.idle.busy();
    this.loop.ask();
  }

  /** Draw on the next animation frame and then every `ms`, calling `step` before each. Returns a function that stops it. */
  every(ms: number, step: (now: number) => void): () => void {
    return this.loop.every(ms, step);
  }

  /** Call `then` after each frame drawn. Returns a function that stops it. */
  drawn(then: () => void): () => void {
    this.after.add(then);
    return () => void this.after.delete(then);
  }

  /**
   * Call `then` when a lost WebGL context is restored, so you can add meshes and textures again. Shadings are kept.
   * Returns a function that stops it.
   */
  restored(then: () => void): () => void {
    return this.context.restored(then);
  }

  /**
   * Resolves when the named shadings, or all, have compiled and every texture is uploaded. Rejects with the reason if
   * one of them fails, once no other texture is being uploaded.
   */
  ready(names: readonly string[] = [...this.shadings.keys()]): Promise<void> {
    return this.once(names, { all: false, hasTextures: ({ textures }) => textures.isDone() });
  }

  /**
   * Names the frame's draws use that the viewer does not have. Overlays and `Draw.shown` are not checked. A missing
   * mesh is not drawn, a missing texture is treated as unset, and a missing shading makes drawing throw.
   */
  missing({ draws }: Frame): Missing {
    const { renderer } = this;
    const not = (names: Iterable<string | undefined>, held: (name: string) => boolean) => [...new Set(names)].filter((name): name is string => name !== undefined && !held(name));
    return {
      meshes: not(draws.map(({ mesh }) => mesh), (name) => renderer?.meshes.has(name) ?? false),
      textures: not(draws.flatMap(({ material }) => texturesOf(material)), (name) => renderer?.textures.has(name) ?? false),
      shadings: not(draws.map(({ material }) => material.shading), (name) => this.shadings.has(name)),
    };
  }

  /**
   * Draw `frame` now, for a page that does not use `frames`. Returns false and keeps the old picture while a shader
   * compiles or a texture it uses is uploaded; the frame is drawn when they are ready.
   */
  draw(frame: Frame): boolean {
    const drawn = this.drawNow(frame);
    this.given = frame;
    this.owed = !drawn;
    return drawn;
  }

  /**
   * The `id` of the draw under a point of the last frame, in CSS pixels from the canvas's top left; null if there is
   * none.
   */
  async pick(x: number, y: number): Promise<number | null> {
    if (!this.renderer || !this.seen) return null;
    if (!this.renderer.isReady(true)) await this.once([], { all: true, hasTextures: () => true });
    const { scale } = this.buffer();
    return this.renderer?.pick(Math.floor((x + 0.5) * scale), Math.floor((y + 0.5) * scale)) ?? null;
  }

  /**
   * The line through a point of the last frame, in CSS pixels from the top left, in a mesh's own space; null before the
   * first frame.
   */
  ray(mesh: Target, x: number, y: number): Ray | null {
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

  /**
   * Where a point in a mesh's own space is in the last frame, in CSS pixels from the top left; null if it is behind the
   * camera.
   */
  project(mesh: Target, point: Vec3): readonly [number, number] | null {
    const seen = this.through(mesh);
    if (!seen) return null;
    const [x, y, , w] = apply(seen, point);
    return w > 1e-6 ? [((x / w + 1) / 2) * this.size.width, ((1 - y / w) / 2) * this.size.height] : null;
  }

  /** The box, in Scena's space, around meshes at rest or draws at their `place`; null if the viewer has none of them. */
  box(...of: readonly Target[]): Box | null {
    return this.renderer ? bounds(this.renderer.meshes, of) : null;
  }

  /** The current frame's pixels, at the drawing buffer's size. Pass a temporary frame to capture it without publishing it. Null if there is nothing to draw. */
  async capture(snapshot?: Frame): Promise<Picture | null> {
    const frame = snapshot ?? this.source?.(this.view(performance.now())) ?? this.given ?? this.seen;
    if (!frame) return null;
    if (!this.drawNow(frame, !snapshot)) {
      await this.once([...new Set(frame.draws.map(({ material }) => material.shading))], { all: true, hasTextures: (renderer) => !renderer.isWaiting(frame) });
      if (!this.drawNow(frame, !snapshot)) return null;
    }
    const { width, height } = this.buffer();
    const pending = this.renderer?.pixels(this.buffer());
    if (snapshot && this.seen) this.drawNow(this.seen, false);
    const pixels = await pending;
    if (!pixels) return null;
    const data = upright(pixels, width, height);
    // The canvas stores premultiplied colour, and an image file does not. In a glow the colour is brighter than its
    // alpha, which a file cannot store, so its alpha is raised to its brightness.
    for (let at = 0; at < data.length; at += 4) {
      const alpha = (data[at + 3] = Math.max(data[at], data[at + 1], data[at + 2], data[at + 3]));
      if (alpha === 0 || alpha === 255) continue;
      for (let channel = at; channel < at + 3; channel++) data[channel] = (data[channel] * 255) / alpha;
    }
    return { width, height, data };
  }

  /**
   * Free all GPU resources. If the canvas is not in the page its WebGL context is lost too, and the canvas cannot be
   * reused.
   */
  dispose(): void {
    this.loop.stop();
    this.idle.dispose();
    this.watching?.disconnect();
    if (this.polling !== null) clearTimeout(this.polling);
    for (const { failed } of this.waiting) failed(disposed());
    this.waiting = [];
    this.renderer?.dispose();
    this.renderer = null;
    this.source = null;
    this.context.dispose();
  }

  private drawNow(frame: Frame, publish = true): boolean {
    const { renderer } = this;
    if (!renderer || this.context.gl.isContextLost() || this.size.width === 0 || this.size.height === 0) return false;
    this.idle.busy();
    if (!renderer.draw(frame, this.buffer())) return false;
    if (!publish) return true;
    this.seen = frame;
    for (const then of this.after) then();
    return true;
  }

  /** Draw the next frame, if there is one. Returns whether it was drawn. */
  private next(now: number): boolean {
    const frame = this.source ? this.source(this.view(now)) : (this.given ?? this.seen);
    this.owed = false;
    const drawn = frame !== null && this.drawNow(frame);
    this.owed = frame !== null && !drawn;
    return drawn;
  }

  private view(now: number): View {
    const { width, height } = this.size;
    return { now, width, height, aspect: height > 0 ? width / height : 1 };
  }

  private geometry(name: string): Geometry | null {
    if (!this.renderer) return null;
    const mesh = this.renderer.meshes.get(name);
    if (!mesh) throw new ScenaError(`The viewer has no mesh named ${name}.`, { code: "INVALID_MESH" });
    return mesh;
  }

  /** A mesh's own numbers to the last frame's picture. */
  private through(of: Target): Mat4 | null {
    const { mesh, place } = stoodAs(of);
    const held = this.renderer?.meshes.get(mesh);
    if (!held || !this.seen || this.size.width === 0) return null;
    const { view, projection } = this.seen.camera;
    return multiply(multiply(projection, view), held.standsAt(place));
  }

  private buffer(): Buffer {
    const { width, height } = this.size;
    const scale = Math.min(this.scale, Math.sqrt(this.most / Math.max(1, width * height)));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
  }

  /** Match the drawing buffer to the canvas; whether it was another size. */
  private measure(canvas: HTMLCanvasElement): boolean {
    if (!this.fit(canvas.clientWidth, canvas.clientHeight)) return false;
    if (canvas.clientWidth !== this.size.width || canvas.clientHeight !== this.size.height) {
      // Without a CSS size the canvas would grow with each measurement.
      canvas.style.width = `${this.size.width}px`;
      canvas.style.height = `${this.size.height}px`;
    }
    return true;
  }

  /** Set an offscreen viewer's size in CSS pixels. Zero suspends drawing. */
  resize(this: Viewer<OffscreenCanvas>, width: number, height: number): void {
    if (![width, height].every(side => Number.isSafeInteger(side) && side >= 0)) {
      throw new ScenaError("Invalid canvas size.", { code: "INVALID_SIZE" });
    }
    // A suspended canvas keeps its buffer. Resuming at the same size must
    // still give the frame source a chance to finish an outstanding draw.
    const resized = width !== this.size.width || height !== this.size.height;
    if (this.fit(width, height) || (resized && width && height)) this.changed();
  }

  private fit(cssWidth: number, cssHeight: number): boolean {
    const { canvas } = this;
    this.size = { width: cssWidth, height: cssHeight };
    if (this.size.width === 0 || this.size.height === 0) return false;
    const { width, height } = this.buffer();
    if (canvas.width === width && canvas.height === height) return false;
    canvas.width = width;
    canvas.height = height;
    return true;
  }

  private once(names: readonly string[], { all, hasTextures }: Pick<Waiting, "all" | "hasTextures">): Promise<void> {
    return new Promise((done, failed) => {
      if (this.context.isDisposed) return failed(disposed());
      this.waiting.push({ names, all, hasTextures, done, failed });
      this.answer();
    });
  }

  /** Take up what has compiled and upload textures, a share at a time, until both are done. */
  private poll(): void {
    if (this.polling !== null) return;
    this.polling = setTimeout(() => {
      this.polling = null;
      if (!this.renderer) return;
      const isBusy = this.renderer.advance();
      this.answer();
      // Logged once each. The replaced shading stays in use, so nothing on screen shows the error.
      for (const why of this.renderer.surfaces.failures()) {
        if (!this.told.has(why)) console.error(JSON.stringify(why));
        this.told.add(why);
      }
      if (this.owed || this.renderer.surfaces.hasReplacement()) this.changed();
      if (isBusy) this.poll();
    }, COMPILE_POLL_MS);
  }

  private answer(): void {
    const { renderer } = this;
    if (!renderer) return;
    this.waiting = this.waiting.filter(({ names, all, hasTextures, done, failed }) => {
      try {
        // A pending program must not hide another program's failure from this waiter.
        let compiled = true;
        for (const name of names) if (!renderer.surfaces.isReady(name)) compiled = false;
        if (!compiled || !renderer.isReady(all) || !hasTextures(renderer)) return true;
        done();
      } catch (why) {
        if (why instanceof ScenaError) this.told.add(why);
        failed(why);
      }
      return false;
    });
  }
}

function stoodAs(of: Target): Pick<Draw, "mesh" | "place"> {
  return typeof of === "string" ? { mesh: of } : of;
}

export function bounds(meshes: ReadonlyMap<string, Placement>, of: readonly Target[]): Box | null {
  return around(of.flatMap((one) => {
    const { mesh, place } = stoodAs(one);
    const held = meshes.get(mesh);
    return held ? [held.boxAt(place)] : [];
  }));
}
