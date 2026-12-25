import { ScenaError } from "../contract/error.ts";
import type { Gpu } from "./gpu.ts";

/** A texture to draw into and read after. */
export function picture(gpu: Gpu, format: number, width: number, height: number, filter: number): WebGLTexture {
  const { gl } = gpu;
  const texture = gl.createTexture();
  gpu.edit(texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gpu.edit(null);
  return texture;
}

/** A framebuffer over the textures given. */
export function targetOf(gpu: Gpu, colour: WebGLTexture | null, depth: WebGLTexture | null = null): WebGLFramebuffer {
  const { gl } = gpu;
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  if (colour) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colour, 0);
  if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
  if (!colour) {
    // Both none, or a target of depth alone is incomplete.
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
  }
  return checked(gl, target);
}

/** A framebuffer of `samples` a pixel, colour in half floats, and depth. */
export function sampled(gpu: Gpu, width: number, height: number): { target: WebGLFramebuffer; buffers: WebGLRenderbuffer[] } {
  const { gl } = gpu;
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  const buffers = ([[gl.RGBA16F, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]] as const).map(([format, at]) => {
    const buffer = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, gpu.samples, format, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, buffer);
    return buffer;
  });
  return { target: checked(gl, target), buffers };
}

function checked(gl: WebGL2RenderingContext, target: WebGLFramebuffer): WebGLFramebuffer {
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new ScenaError("The GPU has no room for the buffers a picture is drawn in.");
  return target;
}

/** The pixels of a run of the target bound now, bottom row first, once the GPU has drawn them; null where it was lost. */
export function read(gl: WebGL2RenderingContext, x: number, y: number, width: number, height: number): Promise<Uint8Array | null> {
  // Through a buffer and a fence: read into memory, the page waits for the GPU, 3 to 10 ms in Chromium whatever the GPU.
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
      // A context lost and back between two looks answers nothing for a fence it no longer has.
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
