import { plain, ScenaError, Viewer } from "../../src/index.ts";
import { contextOf } from "../../src/gpu/context.ts";
import { sphere } from "../shapes.ts";
import { counted, framed, middle, opened, SIZE } from "./staged.ts";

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

/** Black isolates transmittance from the final sRGB colour. */
export async function coveredSheet() {
  const viewer = opened();
  try {
    viewer.mesh("lining", sphere(0.7, [1, 0, 0], 16));
    await viewer.ready();
    const black = plain.material({ colour: [0, 0, 0], opacity: 0.5 });
    const lining = { mesh: "lining", material: black };
    const sheet = { mesh: "left", material: { ...black, composite: "over" as const } };
    const alpha = [];
    for (const draws of [[lining], [sheet], [lining, sheet], [lining]]) {
      viewer.draw(framed(draws, { show: "unlit" }));
      alpha.push((await middle(viewer))[3]);
    }
    return alpha;
  } finally {
    viewer.dispose();
  }
}

/** A closed translucent mesh contributes once over its opaque lining. */
export async function sheet() {
  const viewer = opened();
  try {
    viewer.mesh("lining", sphere(0.7, [1, 0, 0], 16));
    await viewer.ready();
    const background = { mesh: "lining", material: plain.material({ colour: [0, 0, 1] }) };
    const blocks: number[][] = [];
    for (const opacity of [0.5, 0, 1]) {
      const material = plain.material({ colour: [1, 0, 0], composite: "over", opacity });
      viewer.draw(framed([{ mesh: "left", material }, background], { show: "unlit" }));
      const { data, width, height } = (await viewer.capture())!;
      const first = 4 * (width * (height / 2) + width / 4);
      blocks.push([...data.slice(first, first + 16)]);
    }
    return blocks;
  } finally {
    viewer.dispose();
  }
}

/** Repeated faces share one sheet. A second sheet has its own coverage. */
export async function overlappingSheets() {
  const viewer = opened();
  try {
    const shell = sphere(0.8, [1, 0, 0], 16);
    const indices = new Uint32Array(2 * shell.indices.length);
    indices.set(shell.indices);
    indices.set(shell.indices, shell.indices.length);
    viewer.mesh("fold", { ...shell, indices });
    viewer.mesh("lining", sphere(0.6, [1, 0, 0], 16));
    viewer.mesh("middle", sphere(0.7, [1, 0, 0], 16));
    await viewer.ready();
    const blue = { mesh: "lining", material: plain.material({ colour: [0, 0, 1] }) };
    const green = { mesh: "middle", material: plain.material({ colour: [0, 1, 0], composite: "over", opacity: 0.5 }) };
    const red = { mesh: "fold", material: plain.material({ colour: [1, 0, 0], composite: "over", opacity: 0.5 }) };
    const layered = framed([green, red, blue], { show: "unlit" });
    const uploads = [0, 1].map(() => counted(viewer, () => viewer.draw(layered)).bufferSubData);
    const pixels = [];
    for (const draws of [[red, blue], [green, red, blue], [red, green, blue], [red, { ...blue, mesh: "left" }], [blue]]) {
      viewer.draw(framed(draws, { show: "unlit" }));
      pixels.push(await middle(viewer));
    }
    const sheet = { ...red, mesh: "left", id: 1 };
    const solid = { ...blue, mesh: "left", id: 2 };
    const picks = [];
    for (const draws of [[sheet, solid], [solid, sheet]]) {
      viewer.draw(framed(draws, { show: "unlit" }));
      picks.push(await viewer.pick(SIZE.width / 4, SIZE.height / 2));
    }
    return { pixels, picks, uploads };
  } finally {
    viewer.dispose();
  }
}

export async function sheetCoverage() {
  const viewer = opened();
  try {
    viewer.mesh("lining", sphere(0.6, [1, 0, 0], 16));
    viewer.texture("base", { width: 1, height: 1, srgb: false, format: "rgba8", data: new Uint8Array([255, 0, 0, 128]) });
    await viewer.ready();
    const blue = { mesh: "lining", material: plain.material({ colour: [0, 0, 1] }) };
    const pixels = [];
    for (const cutoff of [0.75, 0.25]) {
      const material = plain.material({ base: "base", coverage: "cutout", cutoff, composite: "over", opacity: 0.5 });
      viewer.draw(framed([blue, { mesh: "left", material }], { show: "unlit" }));
      pixels.push(await middle(viewer));
    }
    let failure;
    try {
      const invalid = { ...blue.material, composite: "add" as "over" };
      viewer.draw(framed([{ mesh: "left", material: invalid }]));
    } catch (error) {
      if (!(error instanceof ScenaError)) throw error;
      failure = { code: error.code, message: error.message };
    }
    return { pixels, failure };
  } finally {
    viewer.dispose();
  }
}
