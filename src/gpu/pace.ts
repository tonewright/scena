import type { Gpu } from "./gpu.ts";
import { picture, read, targetOf } from "./target.ts";

// The most bytes uploaded before the page gets a turn: 3 to 6 ms of its time on a desktop.
const SHARE = 8 << 20;

/** Holds uploads to a share at a time, so that the page never waits for the GPU to take them. */
export class Pace {
  private sent = 0;
  /** The share the GPU has not taken yet; null if there is none. */
  private taking: object | null = null;
  private readonly dot: WebGLTexture;
  private readonly target: WebGLFramebuffer;

  constructor(private readonly gpu: Gpu) {
    this.dot = picture(gpu, gpu.gl.RGBA8, 1, 1, gpu.gl.NEAREST);
    this.target = targetOf(gpu, this.dot);
  }

  /** Whether `bytes` more fit in this share. In a hidden page all do: nobody sees it stall, and its timers are slow. */
  fits(bytes: number): boolean {
    return document.hidden || this.sent + bytes <= SHARE;
  }

  spend(bytes: number): void {
    this.sent += bytes;
  }

  /** Begin the next share. Returns false if the GPU has not taken the last one yet. */
  next(): boolean {
    // What was uploaded outside a share, such as a small texture, counts as one.
    if (!this.taking) this.end();
    if (this.taking && !document.hidden) return false;
    this.reset();
    return true;
  }

  /** Forget what was sent, unless the GPU is still taking it. */
  rest(): void {
    if (!this.taking) this.reset();
  }

  /** End the share, and learn when the GPU has taken it. */
  end(): void {
    if (this.sent === 0) return;
    const { gl } = this.gpu;
    const share = (this.taking = {});
    // A pixel is read, because half the fences after nothing but uploads take 200 ms in Chromium on Direct3D 11.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    void read(gl, 0, 0, 1, 1).then(() => {
      if (this.taking === share) this.reset();
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private reset(): void {
    this.taking = null;
    this.sent = 0;
  }

  dispose(): void {
    this.gpu.gl.deleteFramebuffer(this.target);
    this.gpu.forget(this.dot);
  }
}
