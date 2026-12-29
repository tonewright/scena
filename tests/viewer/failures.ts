import { ScenaError, Viewer } from "../../src/index.ts";
import { sphere } from "../shapes.ts";
import { both, counted, flat, framed, opened } from "./staged.ts";

export function invalidSizes() {
  return [{ scale: 0 }, { scale: Infinity }, { most: NaN }, { most: -1 }, { most: 0.5 }].map((options) => {
    try {
      new Viewer(document.createElement("canvas"), options).dispose();
      return null;
    } catch (error) {
      if (error instanceof ScenaError) return error.code;
      throw error;
    }
  });
}

export async function refusedTexture() {
  const viewer = opened();
  try {
    await viewer.ready();
    const gl = viewer.canvas.getContext("webgl2")!;
    const texture = { format: "rgba8", srgb: false, width: 1, height: 1, data: new Uint8Array(4) } as const;
    viewer.texture("test", texture);
    await viewer.ready();
    Object.defineProperty(gl, "createTexture", { configurable: true, value: () => null });
    try {
      viewer.texture("test", texture);
      return null;
    } catch (error) {
      if (!(error instanceof ScenaError)) throw error;
      return { code: error.code, gl: gl.getError() };
    } finally {
      Reflect.deleteProperty(gl, "createTexture");
    }
  } finally {
    viewer.dispose();
  }
}

export async function unobserved() {
  const viewer = opened();
  const log = console.error;
  try {
    await viewer.ready();
    await new Promise<void>(resolve => {
      console.error = (...args) => {
        log(...args);
        if (String(args[0]).includes("SHADER_COMPILE")) resolve();
      };
      viewer.shading(flat("broken", "vec3(nothing)"));
    });
    viewer.shading(flat("another", "vec3(1.0)"));
    await viewer.ready(["another"]);
  } finally {
    console.error = log;
    viewer.dispose();
  }
}

export async function retryPalette() {
  const viewer = opened();
  try {
    const mesh = sphere(0.8, [1, 0, 0], 8);
    const slots = mesh.positions.length / 3 * 8;
    viewer.mesh("left", { ...mesh, skin: { joints: new Uint16Array(slots), weights: new Uint8Array(slots) } });
    await viewer.ready();
    const pose = (bones: number) => framed(both(), { poses: { left: new Float32Array(bones * 12) } });
    const first = pose(2), next = pose(1025);
    viewer.draw(first);
    const gl = viewer.canvas.getContext("webgl2")!;
    let code;
    Object.defineProperty(gl, "createTexture", { configurable: true, value: () => null });
    try {
      viewer.draw(next);
    } catch (error) {
      if (!(error instanceof ScenaError)) throw error;
      code = error.code;
    } finally {
      Reflect.deleteProperty(gl, "createTexture");
    }
    const retry = counted(viewer, () => viewer.draw(next));
    const same = counted(viewer, () => viewer.draw(next));
    return { code, uploads: retry.texSubImage2D, repeated: same.texSubImage2D, gl: gl.getError() };
  } finally {
    viewer.dispose();
  }
}
