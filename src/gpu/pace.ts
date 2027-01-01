import { ScenaError } from "../contract/error.ts";
import type { Gpu } from "./gpu.ts";
import { picture, targetOf } from "./target.ts";

// The most bytes uploaded before the page gets a turn: 3 to 6 ms of its time on a desktop.
const SHARE = 8 << 20;

/** Holds uploads to a share at a time, so that the page never waits for the GPU to take them. */
export class Pace {
  private sent = 0;
  private taking: WebGLSync | null = null;
  private readonly pixel: WebGLBuffer;
  private readonly dot: WebGLTexture;
  private readonly target: WebGLFramebuffer;

  constructor(private readonly gpu: Gpu) {
    this.dot = picture(gpu, gpu.gl.RGBA8, 1, 1, gpu.gl.NEAREST);
    this.target = targetOf(gpu, this.dot);
    const { gl } = gpu;
    this.pixel = gl.createBuffer();
    if (!this.pixel) {
      gl.deleteFramebuffer(this.target);
      gpu.forget(this.dot);
      throw new ScenaError("Cannot allocate the upload buffer.", { code: gl.isContextLost() ? "CONTEXT_LOST" : "GPU_LIMIT" });
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pixel);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, 4, gl.STREAM_COPY);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  }

  /** Whether `bytes` more fit in this share. In a hidden page all do: nobody sees it stall, and its timers are slow. */
  fits(bytes: number): boolean {
    return globalThis.document?.hidden || (!this.taking && this.sent + bytes <= SHARE);
  }

  spend(bytes: number): void {
    this.sent += bytes;
  }

  /** Begin the next share. Returns false if the GPU has not taken the last one yet. */
  next(): boolean {
    // What was uploaded outside a share, such as a small texture, counts as one.
    if (!this.taking) this.end();
    const { gl } = this.gpu;
    if (this.taking && !globalThis.document?.hidden && gl.getSyncParameter(this.taking, gl.SYNC_STATUS) === gl.UNSIGNALED) return false;
    this.rest();
    return true;
  }

  /** End the share. The viewer's next upload turn polls the fence without copying a pixel back to the page. */
  end(): void {
    if (this.taking || this.sent === 0 || globalThis.document?.hidden) return;
    const { gl } = this.gpu;
    // A pixel transfer prevents long delays after upload-only fences on Direct3D 11.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.target);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pixel);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    this.taking = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
  }

  rest(): void {
    if (this.taking) this.gpu.gl.deleteSync(this.taking);
    this.taking = null;
    this.sent = 0;
  }

  dispose(): void {
    this.rest();
    this.gpu.gl.deleteBuffer(this.pixel);
    this.gpu.gl.deleteFramebuffer(this.target);
    this.gpu.forget(this.dot);
  }
}
