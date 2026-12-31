import { ScenaError } from "../contract/error.ts";
import type { Gpu } from "./gpu.ts";

/** Allocate a texture or report the context failure before binding it. */
export function allocate(gl: WebGL2RenderingContext): WebGLTexture {
  const texture = gl.createTexture();
  if (texture) return texture;
  if (gl.isContextLost()) throw new ScenaError("WebGL context lost during texture upload.", { code: "CONTEXT_LOST" });
  throw new ScenaError("The GPU could not allocate a texture.", { code: "GPU_LIMIT" });
}

/** A texture with one level and no mips: to draw into, or to hold data. */
export function picture(gpu: Gpu, format: number, width: number, height: number, filter: number): WebGLTexture {
  const { gl } = gpu;
  const texture = allocate(gl);
  gpu.edit(texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gpu.edit(null);
  return texture;
}

/** A framebuffer that draws into the given textures. */
export function targetOf(gpu: Gpu, colour: WebGLTexture | null, depth: WebGLTexture | null = null): WebGLFramebuffer {
  const { gl } = gpu;
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  if (colour) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colour, 0);
  if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
  if (!colour) {
    // Without a colour texture both must be none, or the framebuffer is incomplete.
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return target;
}

/** Output zero supplies alpha to coverage. Only the half-float colour at output one is read back. */
export function sampled(gpu: Gpu, width: number, height: number): { target: WebGLFramebuffer; buffers: WebGLRenderbuffer[] } {
  const { gl } = gpu;
  const target = gl.createFramebuffer();
  const buffers: WebGLRenderbuffer[] = [];
  if (!target) throw new ScenaError("Cannot allocate the picture framebuffer.", { code: "GPU_LIMIT" });
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  try {
    const attachments = [
      [gl.R8, gl.COLOR_ATTACHMENT0],
      [gl.RGBA16F, gl.COLOR_ATTACHMENT1],
      [gl.DEPTH24_STENCIL8, gl.DEPTH_STENCIL_ATTACHMENT],
    ] as const;
    for (const [format, at] of attachments) {
      const buffer = gl.createRenderbuffer();
      if (!buffer) throw new ScenaError("Cannot allocate a picture buffer.", { code: "GPU_LIMIT" });
      buffers.push(buffer);
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, gpu.samples, format, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, buffer);
    }
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    // Only check the largest framebuffer. Each check waits for the GPU.
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      if (gl.isContextLost()) throw new ScenaError("Context lost allocating the picture.", { code: "CONTEXT_LOST" });
      throw new ScenaError("Cannot create the picture buffers. Try a smaller pixel budget.", { code: "GPU_LIMIT" });
    }
    return { target, buffers };
  } catch (error) {
    gl.deleteFramebuffer(target);
    for (const buffer of buffers) gl.deleteRenderbuffer(buffer);
    throw error;
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}

/** `read`'s rows from the top down, as `ImageData` stores them. */
export function upright(rows: Uint8Array, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const data = new Uint8ClampedArray(rows.length);
  for (let row = 0; row < height; row++) data.set(rows.subarray(row * width * 4, (row + 1) * width * 4), (height - 1 - row) * width * 4);
  return data;
}

/** The pixels of a rectangle of the bound target, bottom row first, once the GPU has drawn them; null if the context is lost. */
export function read(gl: WebGL2RenderingContext, x: number, y: number, width: number, height: number): Promise<Uint8Array | null> {
  // Read through a buffer and a fence. Reading into memory makes the page wait for the GPU, 3 to 10 ms in Chromium.
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, width * height * 4, gl.STREAM_READ);
  gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  return new Promise((resolve) => {
    const look = () => {
      if (gl.isContextLost() || !fence) return resolve(null);
      const status = gl.getSyncParameter(fence, gl.SYNC_STATUS) as number | null;
      // Null if the context was lost and restored since the last check, because the fence is gone.
      if (status === null) return resolve(null);
      if (status !== gl.SIGNALED) return void setTimeout(look, 1);
      const pixels = new Uint8Array(width * height * 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteBuffer(buffer);
      gl.deleteSync(fence);
      resolve(pixels);
    };
    setTimeout(look, 1);
  });
}
