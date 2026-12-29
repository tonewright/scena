import { orbit, plain, shading, STUDIO, Viewer, type Box, type Draw, type Frame, type Shading } from "../../src/index.ts";
import { sphere } from "../shapes.ts";

export const SIZE = { width: 200, height: 160 };

export const flat = (name: string, colour: string, more = "") => shading({ name, shade: `vec3 shade(Surface s, Light l) { ${more} return ${colour}; }` });

/** `beside` keeps the earlier canvases in the page. */
export function opened(shadings: readonly Shading[] = [plain], beside = false, scale = 1): Viewer {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = `display: block; width: ${SIZE.width}px; height: ${SIZE.height}px`;
  if (!beside) document.body.replaceChildren();
  document.body.append(canvas);
  const viewer = new Viewer(canvas, { shadings, scale });
  viewer.mesh("left", sphere(0.8, [1, 0, 0], 16));
  viewer.mesh("right", sphere(0.8, [-1, 0, 0], 16));
  return viewer;
}

export const WHOLE: Box = { min: [-1.8, -0.8, -0.8], max: [1.8, 0.8, 0.8] };

export function framed(draws: readonly Draw[], more: Partial<Frame> = {}): Frame {
  return { draws, camera: orbit.camera(orbit.frame(WHOLE, SIZE), SIZE.width / SIZE.height, WHOLE), light: STUDIO, ...more };
}

export const both = (material = plain.material()): Draw[] => [{ mesh: "left", id: 7, material }, { mesh: "right", id: 70000, material }];

export async function middle(viewer: Viewer): Promise<number[]> {
  const { width, height, data } = (await viewer.capture())!;
  const at = (Math.floor(height / 2) * width + Math.floor(width * 0.25)) * 4;
  return [...data.subarray(at, at + 4)];
}

/** How many times each WebGL call is made while `then` runs. */
export function counted(viewer: Viewer, then: () => void): Record<string, number> {
  const gl = viewer.canvas.getContext("webgl2") as unknown as Record<string, unknown>;
  const counts: Record<string, number> = {};
  const watched = ["drawElements", "drawArrays", "bufferData", "bufferSubData", "texSubImage2D", "useProgram", "bindTexture"];
  for (const name of watched) {
    const call = gl[name] as (...args: unknown[]) => unknown;
    counts[name] = 0;
    gl[name] = (...args: unknown[]) => {
      counts[name]++;
      return call.apply(gl, args);
    };
  }
  then();
  for (const name of watched) delete gl[name];
  return counts;
}

/** A shading whose values are more than a GPU reads at once. */
export const tooWide = (name: string) => shading({ name, values: { all: "vec4[4200]" }, shade: "vec3 shade(Surface s, Light l) { return material.all[0].rgb; }" });

/** The message a call threw, or null if it did not throw. */
export function why(then: () => unknown): string | null {
  try {
    then();
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

export const pause = (ms: number) => new Promise((then) => setTimeout(then, ms));
