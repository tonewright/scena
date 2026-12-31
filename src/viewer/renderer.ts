import type { Frame, Overlay } from "../contract/frame.ts";
import { texturesOf, type Shading } from "../contract/shading.ts";
import { Geometry } from "../gpu/geometry.ts";
import { Gpu } from "../gpu/gpu.ts";
import { read } from "../gpu/target.ts";
import { Textures } from "../gpu/textures.ts";
import { centreOf } from "../math/box.ts";
import { apply, IDENTITY, multiply } from "../math/matrix.ts";
import type { Vec3 } from "../math/vector.ts";
import { checkFinish, Finisher } from "../passes/finish.ts";
import { Heats } from "../passes/heat.ts";
import { LineSets } from "../passes/lines.ts";
import { Memo } from "../passes/memo.ts";
import { Outlines } from "../passes/outline.ts";
import { areReady, type Pass } from "../passes/pass.ts";
import { Picker } from "../passes/pick.ts";
import { Relief } from "../passes/relief.ts";
import { Shadow, toShadow } from "../passes/shadow.ts";
import { stage, type Stage } from "../passes/stage.ts";
import { Surfaces } from "../passes/surface.ts";
import { View } from "../passes/view.ts";

/** The drawing buffer's size, and how many of its pixels a CSS pixel is. */
export type Buffer = { readonly width: number; readonly height: number; readonly scale: number };

/** Everything that belongs to one context, and the order the passes draw in. */
export class Renderer {
  readonly gpu: Gpu;
  readonly textures: Textures;
  readonly surfaces: Surfaces;
  readonly meshes = new Map<string, Geometry>();
  private readonly view: View;
  private readonly shadow: Shadow;
  private readonly relief: Relief;
  private readonly outlines: Outlines;
  private readonly heats: Heats;
  private readonly finisher: Finisher;
  private readonly lines: LineSets;
  private readonly picker: Picker;
  /** Every pass, for what applies to all of them. */
  private readonly passes: readonly Pass[];
  private readonly memo = new Memo();
  private shadowKey: Vec3 | null = null;
  private needsMask = false;
  private pair = false;
  private hasLayers = false;
  private hasDepth = false;
  private hasOcclusion = false;
  private last: Stage | null = null;

  constructor(private readonly gl: WebGL2RenderingContext, shadings: Iterable<Shading>) {
    this.gpu = new Gpu(gl);
    this.view = new View(this.gpu);
    this.textures = new Textures(this.gpu);
    this.finisher = new Finisher(this.gpu);
    this.shadow = new Shadow(this.gpu);
    this.relief = new Relief(this.gpu);
    this.outlines = new Outlines(this.gpu);
    this.heats = new Heats(this.gpu);
    this.lines = new LineSets(this.gpu);
    this.picker = new Picker(this.gpu);
    this.passes = [this.finisher, this.shadow, this.relief, this.outlines, this.heats, this.lines, this.picker];
    this.surfaces = new Surfaces(this.gpu);
    for (const one of shadings) this.surfaces.hold(one);
  }

  /** Finish what has compiled, and upload the next share of the textures. Returns whether to call it again. */
  advance(): boolean {
    const compiling = this.gpu.settle();
    return this.textures.advance() || compiling;
  }

  hold(name: string, mesh: Geometry): void {
    this.drop(name);
    this.meshes.set(name, mesh);
  }

  drop(name: string): void {
    this.meshes.get(name)?.dispose();
    this.meshes.delete(name);
    this.last = null;
  }

  /** Draw `frame` on the canvas. Returns false and draws nothing while a program or texture it needs is not ready. */
  draw(frame: Frame, size: Buffer): boolean {
    const wanted = this.surfaces.reads({ frame });
    if (!wanted || this.isWaiting(frame)) return false;
    const { gl, gpu, textures } = this;
    const lit = frame.show === undefined;
    if (lit && frame.finish) checkFinish(frame.finish);
    const outlined = lit && frame.outline !== undefined;
    const inked = outlined && frame.outline?.inside !== false;
    const over = (kind: Overlay["kind"]) => frame.over?.some((one) => one.kind === kind) ?? false;
    if (!areReady([
      this.finisher,
      ...(wanted.reaches ? [this.shadow] : []),
      ...(wanted.depth || wanted.closed || wanted.detail || inked ? [this.relief] : []),
      ...(outlined ? [this.outlines] : []),
      ...(over("heat") ? [this.heats] : []),
      ...(over("lines") ? [this.lines] : []),
    ])) return false;
    textures.refresh();
    const all = stage(gl, frame, this.meshes, size);
    const sheets = all.items.filter(item => item.draw.material.composite === "over");
    const now = sheets.length ? { ...all, items: all.items.filter(item => !item.draw.material.composite) } : all;
    if (!this.memo.holds(now, textures)) {
      this.shadowKey = null;
      const foreground = now.items.some(({ draw }) => draw.material.screen === "foreground");
      this.needsMask = foreground || now.items.some(({ draw }) => draw.shadow === false);
      this.pair = foreground && now.items.some(({ draw }) => draw.material.screen === "detail");
      this.hasLayers = false;
      this.hasDepth = this.hasOcclusion = false;
    }

    const key = frame.light.key.to;
    const shadowed = wanted.reaches && now.radius > 0;
    const layers = this.pair && wanted.detail;
    const closed = (layers || wanted.closed || inked) && now.items.length > 0;
    const depth = closed || (wanted.depth && now.items.length > 0);
    const masked = depth && this.needsMask;
    this.view.send(now, shadowed ? toShadow(now.centre, now.radius, key) : IDENTITY, { shadowed, depth, closed, masked });
    const previous = this.shadowKey;
    if (shadowed && (!previous || key.some((v, i) => v !== previous[i]))) {
      this.shadow.draw(now, textures);
      this.shadowKey = key;
    }
    if (depth && (!this.hasDepth || (layers && !this.hasLayers))) {
      this.relief.draw(now, textures, masked, layers);
      this.hasDepth = true;
      this.hasLayers = layers;
      this.hasOcclusion = false;
    }
    if (closed && !this.hasOcclusion) {
      this.relief.close();
      this.hasOcclusion = true;
    }

    this.finisher.begin(size.width, size.height);
    this.shadow.bind();
    if (depth) this.relief.bindForSurface(wanted.depth, closed);
    this.finisher.covering(() => {
      this.surfaces.draw(now, textures);
      if (outlined) this.outlines.draw(now, textures, this.surfaces);
    });
    if (inked && closed && frame.outline) this.relief.ink(frame.outline);
    for (const item of sheets) {
      const sheet = { ...all, items: [item] };
      this.finisher.composite(() => this.surfaces.draw(sheet, textures));
    }
    this.surfaces.sweep();
    this.heats.draw(all, this.meshes, textures);
    this.finisher.end(lit ? (frame.finish ?? {}) : { tone: false }, groundOf(now), size.scale);
    this.lines.draw(all, this.meshes);
    gpu.array(null);
    // Picking breaks depth ties in draw order. Solids precede sheets in both passes.
    this.last = sheets.length ? { ...all, items: [...now.items, ...sheets] } : all;
    return true;
  }

  /** Whether the passes most frames need can draw, or with `all` every pass, overlays and picking included. */
  isReady(all: boolean): boolean {
    return areReady(all ? this.passes : [this.finisher, this.shadow, this.relief, this.outlines]);
  }

  /** Whether a texture that `frame` uses is still to be uploaded. Throws if it could not be. */
  isWaiting({ draws }: Frame): boolean {
    const { textures } = this;
    if (!textures.isBusy) return false;
    return draws.some(({ material, shown }) => [shown, ...texturesOf(material)].some((name) => name !== undefined && textures.isWaiting(name)));
  }

  /** The `id` of the draw at a pixel of the last frame, from its top left. */
  pick(x: number, y: number): Promise<number | null> {
    const { last } = this;
    if (!last || x < 0 || y < 0 || x >= last.width || y >= last.height) return Promise.resolve(null);
    return this.picker.pick(last, this.textures, x, last.height - 1 - y);
  }

  /** The pixels of the frame just drawn. Call it before the browser presents the frame. */
  pixels({ width, height }: Buffer): Promise<Uint8Array | null> {
    this.gpu.onto(null, width, height);
    return read(this.gl, 0, 0, width, height);
  }

  /** Free the buffers a picture is drawn in, most of what a viewer takes. The next picture makes them again. */
  rest(): void {
    for (const one of [this.finisher, this.shadow, this.relief]) one.release();
    this.memo.clear();
    this.gl.flush();
  }

  dispose(): void {
    for (const name of [...this.meshes.keys()]) this.drop(name);
    for (const one of [this.surfaces, ...this.passes, this.textures, this.view, this.gpu]) one.dispose();
  }
}

/** The height of the floor in the picture, under the centre of everything drawn. */
function groundOf({ box, frame: { camera } }: Stage): number {
  if (!box) return 0;
  const [x, y] = centreOf(box);
  const [, up, , w] = apply(multiply(camera.projection, camera.view), [x, y, box.min[2]]);
  return w > 1e-6 ? Math.min(Math.max((up / w) * 0.5 + 0.5, 0), 1) : 0;
}
