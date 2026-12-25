import { plain, Viewer, type Picture } from "../../src/index.ts";
import { FLAT } from "./flat.ts";
import { SCENES } from "./scenes.ts";

/** A picture as it crosses to the test: its size, and its pixels in base64. */
export type Told = { width: number; height: number; data: string };

function told({ width, height, data }: Picture): Told {
  let bytes = "";
  for (let at = 0; at < data.length; at += 32768) bytes += String.fromCharCode(...data.subarray(at, at + 32768));
  return { width, height, data: btoa(bytes) };
}

/** Draw one scene on a canvas of its own. */
async function draw(name: string, width: number, height: number): Promise<Told> {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = `width: ${width}px; height: ${height}px`;
  document.body.replaceChildren(canvas);
  if (name in FLAT) return told(await FLAT[name](canvas, width, height));
  const viewer = new Viewer(canvas, { shadings: [plain] });
  try {
    const frame = SCENES[name](viewer, { width, height });
    viewer.frames(() => frame);
    const picture = await viewer.capture();
    if (!picture) throw new Error(`${name} drew nothing`);
    return told(picture);
  } finally {
    viewer.dispose();
  }
}

declare global {
  interface Window {
    draw: typeof draw;
  }
}

window.draw = draw;
