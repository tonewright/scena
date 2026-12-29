import { plain, type Texture, type Viewer } from "../../src/index.ts";
import { both, framed, middle, opened, pause, why } from "./staged.ts";

const MB = 1 << 20;
const GREEN = 0xff00ff00;
const RED = 0xff0000ff;

const filled = (colour: number, more: Partial<Texture> = {}): Texture => ({ format: "rgba8", width: 2048, height: 2048, srgb: true, data: new Uint8Array(new Uint32Array(2048 * 2048).fill(colour).buffer), ...more });
const wearing = (base?: string) => framed(both(plain.material({ base })), { show: "unlit" });

/** A viewer, and the megabytes of texture it uploaded. From `until` on, the GPU does not report back. */
async function loading() {
  const viewer = opened();
  await viewer.ready();
  const gl = viewer.canvas.getContext("webgl2")!;
  const sent = { all: 0, most: 0, until: Infinity };
  const { texSubImage2D, getSyncParameter } = gl;
  let now = 0;
  gl.texSubImage2D = (...args: unknown[]) => {
    const size = (args[8] as Uint8Array).length / MB;
    // Tasks run in turn, so this one starts after the upload's own task has ended.
    if (now === 0) setTimeout(() => (now = 0));
    now += size;
    sent.all += size;
    sent.most = Math.max(sent.most, now);
    return (texSubImage2D as (...args: unknown[]) => void).apply(gl, args);
  };
  gl.getSyncParameter = (sync, name) => (sent.all >= sent.until ? gl.UNSIGNALED : getSyncParameter.call(gl, sync, name));
  return { viewer, sent };
}

/** A pixel of the canvas as it is, in the task that drew it. Unlike `middle`, it does not draw or wait. */
function seen({ canvas }: Viewer): number[] {
  const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d")!;
  copy.drawImage(canvas, 0, 0);
  return [...copy.getImageData(canvas.width * 0.25, canvas.height / 2, 1, 1).data];
}

/** Three textures of 16 MB each, with the GPU not reporting back at first. */
export async function inParts() {
  const { viewer, sent } = await loading();
  sent.until = 8;
  for (const name of ["a", "b", "c"]) viewer.texture(name, filled(GREEN));
  const others = viewer.draw(wearing());
  await pause(100);
  const untaken = sent.all;
  sent.until = Infinity;
  const early = viewer.draw(wearing("c"));
  await new Promise<void>((then) => viewer.drawn(then));
  const byItself = await middle(viewer);
  await viewer.ready();
  return { untaken, most: sent.most, all: sent.all, others, early, byItself };
}

/** A texture whose level 0 is red and the rest green, drawn small: with every level given, and with only the first two. */
export async function levels() {
  const drawn = async (count: number) => {
    const viewer = opened();
    const data = new Uint32Array(Array.from({ length: count }, (_, level) => Array<number>((1024 >> level) ** 2).fill(level === 0 ? RED : GREEN)).flat());
    viewer.texture("mips", { format: "rgba8", width: 1024, height: 1024, levels: count, srgb: true, data: new Uint8Array(data.buffer) });
    await viewer.ready();
    viewer.draw(wearing("mips"));
    return middle(viewer);
  };
  return { given: await drawn(11), made: await drawn(2) };
}

/** What a caller does to textures while others are half uploaded. */
export async function meanwhile() {
  const { viewer, sent } = await loading();
  viewer.texture("look", filled(RED, { width: 1024, height: 1024 }));
  await pause(50);
  const start = sent.all;
  const upTo = async (megabytes: number) => {
    sent.until = start + megabytes;
    while (sent.all < sent.until) await pause(1);
  };
  for (const [name, colour] of [["dropped", RED], ["halved", GREEN], ["painted", RED]] as const) viewer.texture(name, filled(colour));
  viewer.texture("shrunk", filled(GREEN, { drawn: [512, 512] }));
  await upTo(8);
  viewer.drop({ textures: ["dropped"] });
  await upTo(16);
  viewer.texture("look", filled(GREEN));
  viewer.texels("painted", { x: 0, y: 0, width: 2048, height: 2048 }, filled(GREEN).data);
  const drawn = (name: string) => viewer.draw(wearing(name)) && seen(viewer);
  const atOnce = ["look", "painted"].map(drawn);
  sent.until = Infinity;
  await viewer.ready();
  return { atOnce, later: ["halved", "shrunk"].map(drawn), dropped: viewer.missing(wearing("dropped")).textures };
}

/** A texture whose bytes the caller gave away before it was uploaded, beside one it kept. */
export async function givenAway() {
  const { viewer } = await loading();
  const gone = filled(RED);
  viewer.texture("gone", gone);
  viewer.texture("kept", filled(GREEN));
  structuredClone(gone.data.buffer, { transfer: [gone.data.buffer as ArrayBuffer] });
  const ready = await viewer.ready().then(() => null, (error: Error) => error.message);
  const kept = viewer.draw(wearing("kept")) && (await middle(viewer));
  const touched = [0, 1].map(() => why(() => viewer.texels("gone", { x: 0, y: 0, width: 1, height: 1 }, new Uint8Array(4))));
  const drawn = why(() => viewer.draw(wearing("gone")));
  viewer.texture("gone", filled(GREEN));
  return { messages: [...new Set([ready, ...touched, drawn])], kept, again: viewer.draw(wearing("gone")) && (await middle(viewer)) };
}

/** A canvas resized while the next frame waits for a texture. */
export async function stretched() {
  const { viewer, sent } = await loading();
  viewer.draw(framed(both(plain.material({ colour: [0, 1, 0] })), { show: "unlit" }));
  sent.until = 8;
  viewer.texture("late", filled(RED));
  const early = viewer.draw(wearing("late"));
  const redrawn = new Promise<void>((then) => viewer.drawn(then));
  viewer.canvas.style.width = "300px";
  await redrawn;
  const old = seen(viewer);
  sent.until = Infinity;
  await viewer.ready();
  return { early, width: viewer.canvas.width, old };
}

export async function consecutiveUploads() {
  const { viewer, sent } = await loading();
  try {
    const sheet = (height: number): Texture => ({
      width: 2048, height, format: "rgba8", srgb: true, data: new Uint8Array(2048 * height * 4),
    });
    viewer.texture("first", sheet(1792));
    await viewer.ready();
    viewer.texture("next", sheet(1024));
    await viewer.ready();
    return { most: sent.most, all: sent.all };
  } finally {
    viewer.dispose();
  }
}
