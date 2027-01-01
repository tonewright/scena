import { ScenaError } from "../contract/error.ts";
import type { Frame } from "../contract/frame.ts";
import type { Key, KeyRun, Mesh } from "../contract/mesh.ts";
import { Placement } from "../contract/placement.ts";
import { declaration, type Shading } from "../contract/shading.ts";
import type { Texture } from "../contract/texture.ts";
import { disposed } from "../gpu/context.ts";
import { Upload } from "./copy.ts";
import { Loop } from "./loop.ts";
import { changes, type Command, type Query, type Reply, type Result } from "./messages.ts";
import { bounds, type Options, type Picture, type Target, type View } from "./viewer.ts";

type Waiting = { resolve(value: Result): void; reject(why: ScenaError): void };
const failed = () => new ScenaError("Drawing worker failed.", { code: "WORKER_FAILED" });

/**
 * Transfer a CSS-sized, unused canvas to a dedicated worker running serveViewer.
 * Resources retain their normal ownership. Camera input and frame callbacks
 * stay on the page. Errors from asynchronous uploads end this viewer.
 */
export class WorkerViewer {
  /**
   * Check a throwaway canvas before committing the visible one. Some browsers
   * support canvas transfer but expose WebGL only on the page. Cache the
   * result for one page. A blocked worker gives up after five seconds.
   */
  static async supported(create: () => Worker): Promise<boolean> {
    if (typeof Worker === "undefined" || typeof HTMLCanvasElement === "undefined" || typeof HTMLCanvasElement.prototype.transferControlToOffscreen !== "function") return false;
    let probe: Worker | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const canvas = document.createElement("canvas").transferControlToOffscreen();
      const worker = probe = create();
      return await new Promise<boolean>(resolve => {
        worker.onmessage = ({ data }: MessageEvent<Reply>) => resolve(data.kind === "support" && data.available);
        worker.onerror = event => { event.preventDefault(); resolve(false); };
        worker.onmessageerror = () => resolve(false);
        timer = setTimeout(() => resolve(false), 5000);
        worker.postMessage({ kind: "probe", canvas } satisfies Command, [canvas]);
      });
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      probe?.terminate();
    }
  }

  private readonly watching: ResizeObserver;
  private readonly loop = new Loop(now => this.present(now));
  private readonly meshes = new Map<string, Placement>();
  private readonly waiting = new Map<number, Waiting>();
  private readonly after = new Set<() => void>();
  private readonly again = new Set<() => void>();
  private source?: (view: View) => Frame | null;
  private previous?: Frame;
  private pending = false;
  private dirty = false;
  private ended?: ScenaError;
  private id = 0;
  private width = -1;
  private height = -1;

  constructor(readonly canvas: HTMLCanvasElement, private readonly worker: Worker,
    private readonly onFailure: (error: ScenaError) => void, { scale, most, shadings }: Options = {}) {
    this.watching = new ResizeObserver(() => this.measure());
    worker.onmessage = ({ data }: MessageEvent<Reply>) => this.receive(data);
    worker.onerror = event => { event.preventDefault(); this.stop(failed()); };
    worker.onmessageerror = () => this.stop(failed());
    try {
      const surface = canvas.transferControlToOffscreen();
      this.send({ kind: "open", canvas: surface, options: { scale, most } }, [surface]);
      this.watching.observe(canvas);
      this.measure();
      for (const shading of shadings ?? []) this.shading(shading);
    } catch (reason) {
      this.dispose();
      throw reason instanceof ScenaError ? reason : failed();
    }
  }

  private measure() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (this.width === width && this.height === height) return;
    this.width = width;
    this.height = height;
    this.send({ kind: "size", width, height });
    this.changed();
  }

  private send(command: Command, buffers: Transferable[] = []) {
    if (this.ended) throw this.ended;
    try {
      this.worker.postMessage(command, buffers);
    } catch {
      this.stop(failed());
    }
  }

  private request(query: Extract<Query, { kind: "ready" }>): Promise<void>;
  private request(query: Extract<Query, { kind: "pick" }>): Promise<number | null>;
  private request(query: Extract<Query, { kind: "capture" }>): Promise<Picture | null>;
  private request(query: Query): Promise<Result> {
    return new Promise((resolve, reject) => {
      if (this.ended) return reject(this.ended);
      const id = ++this.id;
      this.waiting.set(id, { resolve, reject });
      this.send({ ...query, id });
    });
  }

  private receive(reply: Reply) {
    if (this.ended) return;
    switch (reply.kind) {
      case "result":
        this.waiting.get(reply.id)?.resolve(reply.value);
        this.waiting.delete(reply.id);
        break;
      case "failure": {
        const error = new ScenaError(reply.error.message, { code: reply.error.code });
        if (reply.id === undefined) return this.stop(error);
        this.waiting.get(reply.id)?.reject(error);
        this.waiting.delete(reply.id);
        break;
      }
      case "restored":
        this.pending = false;
        this.meshes.clear();
        for (const then of this.again) then();
        this.changed();
        break;
      case "drawn":
        this.pending = false;
        for (const then of this.after) then();
        if (this.dirty) this.changed();
        break;
      default: this.stop(failed());
    }
  }

  private current(now: number) {
    const { width, height } = this;
    if (!width || !height) return null;
    return this.source?.({ width, height, aspect: width / height, now }) ?? null;
  }

  private present(now: number) {
    if (this.pending || this.ended) return;
    this.dirty = false;
    const frame = this.current(now);
    if (!frame) return;
    this.pending = true;
    this.send({ kind: "frame", changes: changes(this.previous, frame) });
    this.previous = frame;
  }

  /** Queue a redraw. While a frame is in flight only the newest state will be sampled next. */
  changed(): void {
    this.dirty = true;
    if (!this.pending) this.loop.ask();
  }

  frames(source: (view: View) => Frame | null): void {
    this.source = source;
    this.changed();
  }

  drawn(then: () => void): () => void {
    this.after.add(then);
    return () => void this.after.delete(then);
  }

  restored(then: () => void): () => void {
    this.again.add(then);
    return () => void this.again.delete(then);
  }

  mesh(name: string, mesh: Mesh): void {
    const placement = new Placement(name, mesh);
    this.meshes.set(name, placement);
    const upload = new Upload();
    this.send({ kind: "mesh", name, mesh: upload.mesh({ ...mesh, box: placement.own }) }, upload.buffers);
    this.changed();
  }

  box(...targets: readonly Target[]) {
    return bounds(this.meshes, targets);
  }

  keys(name: string, keys: readonly Key[]): void {
    const upload = new Upload();
    this.send({ kind: "keys", name, keys: keys.map(key => upload.key(key)) }, upload.buffers);
    this.changed();
  }

  rewrite(mesh: string, name: string, run: KeyRun): void {
    const upload = new Upload();
    this.send({ kind: "rewrite", mesh, name, run: upload.run(run) }, upload.buffers);
    this.changed();
  }

  texture(name: string, texture: Texture): void {
    const upload = new Upload();
    this.send({ kind: "texture", name, texture: upload.texture(texture) }, upload.buffers);
    this.changed();
  }

  shading(shading: Shading): void {
    this.send({ kind: "shading", source: declaration(shading) });
    this.changed();
  }

  drop({ meshes = [], textures = [] }: { readonly meshes?: Iterable<string>; readonly textures?: Iterable<string> }): void {
    const names = [...meshes];
    for (const name of names) this.meshes.delete(name);
    this.send({ kind: "drop", meshes: names, textures: [...textures] });
    this.changed();
  }

  async ready(names?: readonly string[]): Promise<void> {
    await this.request({ kind: "ready", names });
  }

  pick(x: number, y: number): Promise<number | null> {
    return this.request({ kind: "pick", x, y });
  }

  capture(snapshot?: Frame): Promise<Picture | null> {
    return this.request({ kind: "capture", frame: snapshot ?? this.current(performance.now()) ?? undefined });
  }

  private stop(reason: ScenaError) {
    if (this.ended) return;
    this.ended = reason;
    this.loop.stop();
    this.watching.disconnect();
    this.worker.terminate();
    for (const pending of this.waiting.values()) pending.reject(reason);
    this.waiting.clear();
    this.meshes.clear();
    this.after.clear();
    this.again.clear();
    this.source = undefined;
    this.previous = undefined;
    if (reason.code !== "DISPOSED") this.onFailure(reason);
  }

  /** Terminate the owned worker. A transferred canvas cannot be reused. */
  dispose(): void { this.stop(disposed()); }
}
