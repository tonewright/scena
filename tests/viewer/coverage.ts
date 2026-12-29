import { plain, Viewer } from "../../src/index.ts";
import { contextOf } from "../../src/gpu/context.ts";
import { sphere } from "../shapes.ts";
import { framed, SIZE } from "./staged.ts";

/** Two covered pixels per block of four for half opacity when no multisample format is available. */
export async function singleSample() {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = `display:block;width:${SIZE.width}px;height:${SIZE.height}px`;
  document.body.replaceChildren(canvas);
  const gl = contextOf(canvas);
  Object.defineProperty(gl, "getInternalformatParameter", { value: () => new Int32Array() });
  const viewer = new Viewer(canvas, { shadings: [plain], scale: 1 });
  try {
    viewer.mesh("sphere", sphere(0.7, [0, 0, 0], 16));
    await viewer.ready();
    const counts = [];
    for (const opacity of [0, 0.5, 1]) {
      viewer.draw(framed([{ mesh: "sphere", material: plain.material({ opacity }) }], { show: "unlit" }));
      const { data, width, height } = (await viewer.capture())!;
      const centre = width * (height / 2) + width / 2;
      const block = [centre, centre + 1, centre + width, centre + width + 1];
      counts.push(block.filter(pixel => data[pixel * 4 + 3] !== 0).length);
    }
    return counts;
  } finally {
    viewer.dispose();
  }
}
