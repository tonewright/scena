import type { Picture } from "../../src/index.ts";
import { FlatViewer, levelFor, type Look, type Sheet } from "../../src/flat/index.ts";
import { read } from "../../src/gpu/target.ts";
import { texels } from "../shapes.ts";

const SIDE = 64;

const top = texels(SIDE, SIDE, (x, y) => {
  const near = Math.hypot(x - 32, y - 32);
  return near < 20 ? [220, 80 + near * 4, 60, 255] : [60, 90 + x, 90 + y, ((x >> 3) + (y >> 3)) % 2 ? 255 : 90];
});

/** A whole level of `SIDE >> level` texels in one grey, so that the picture shows which level is drawn. */
const level = (at: number) => texels(SIDE >> at, SIDE >> at, () => [250 - at * 40, 120, at * 40, 255]);

const joined = (parts: readonly Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
};

const sheet: Sheet = { format: "rgba8", srgb: true, width: SIDE, height: SIDE, levels: 1 };

async function shown(canvas: HTMLCanvasElement, width: number, height: number, look: Look, more?: (viewer: FlatViewer) => void): Promise<Picture> {
  Object.assign(canvas, { width, height });
  const viewer = new FlatViewer(canvas);
  viewer.sheet("sheet", sheet);
  const wanted = levelFor(sheet, look.scale);
  const lack = viewer.lacks(wanted);
  if (lack?.of === "file") viewer.levels("file", 0, top);
  if (lack?.of === "made") viewer.levels("made", lack.from, joined([1, 2, 3, 4, 5, 6].filter((at) => at >= lack.from).map(level)));
  if (viewer.lacks(wanted)) throw new Error("the level asked for is still lacking");
  more?.(viewer);
  viewer.view(look);
  await viewer.ready();
  if (!viewer.draw()) throw new Error("nothing was drawn");
  const rows = await read(canvas.getContext("webgl2")!, 0, 0, width, height);
  if (!rows) throw new Error("the context was lost");
  const data = new Uint8ClampedArray(rows.length);
  for (let row = 0; row < height; row++) data.set(rows.subarray(row * width * 4, (row + 1) * width * 4), (height - 1 - row) * width * 4);
  viewer.dispose();
  return { width, height, data };
}

/** Draws the sheet for the picture of this name on `canvas`. */
export const FLAT: Readonly<Record<string, (canvas: HTMLCanvasElement, width: number, height: number) => Promise<Picture>>> = {
  "a sheet flat": (canvas, width, height) => shown(canvas, width, height, { centre: [32, 32], scale: 0.5, checker: true }),
  "a sheet from far": (canvas, width, height) => shown(canvas, width, height, { centre: [32, 32], scale: 2 }),
  "a sheet near, painted and marked": (canvas, width, height) =>
    shown(canvas, width, height, { centre: [40, 30], scale: 0.25, marks: { mesh: true, seams: true, shared: true } }, (viewer) => {
      viewer.paint({ level: 0, data: top });
      viewer.paint({ level: 0, data: texels(16, 8, () => [255, 255, 255, 255]), region: { x: 36, y: 20, width: 16, height: 8 } });
      const shared = Uint8Array.from({ length: 16 }, (_, at) => (at === 9 ? 2 : 1));
      viewer.marks({ edges: new Float32Array([0.2, 0.2, 0.8, 0.3, 0.8, 0.3, 0.6, 0.8]), seams: new Float32Array([0.5, 0.2, 0.9, 0.2, 0.5, 0.7, 0.9, 0.7]), shared, width: 4, height: 4 });
    }),
};
