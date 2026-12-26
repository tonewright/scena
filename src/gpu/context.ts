import { ScenaError } from "../contract/error.ts";

/** A canvas's WebGL2 context, as every viewer opens it. */
export function contextOf(canvas: HTMLCanvasElement): WebGL2RenderingContext {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, premultipliedAlpha: true });
  if (!gl) throw new ScenaError("This browser has no WebGL2, which Scena draws with.");
  // A canvas returns its existing context even if that context is lost, and calls on it then fail silently.
  if (gl.isContextLost()) throw new ScenaError("This canvas has lost its WebGL context. Use another canvas.");
  return gl;
}

/** The context of one viewer, from its creation until the viewer is disposed. */
export class Context {
  readonly gl: WebGL2RenderingContext;
  private readonly ended = new AbortController();
  private readonly again = new Set<() => void>();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.gl = contextOf(canvas);
  }

  /** Run `lost` when the browser takes the context away, and `back` when it is restored, before the callers of `restored`. */
  watch(lost: () => void, back: () => void): void {
    const { canvas, ended: { signal } } = this;
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      lost();
    }, { signal });
    canvas.addEventListener("webglcontextrestored", () => {
      back();
      for (const then of this.again) then();
    }, { signal });
  }

  get isDisposed(): boolean {
    return this.ended.signal.aborted;
  }

  /** Call `then` each time the context is restored. Returns a function that stops it. */
  restored(then: () => void): () => void {
    this.again.add(then);
    return () => void this.again.delete(then);
  }

  dispose(): void {
    this.ended.abort();
  }
}

/** The error of a call that was waiting on a viewer when it was disposed, or came after. */
export function disposed(): ScenaError {
  return new ScenaError("The viewer has been disposed.");
}
