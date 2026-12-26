import { FlatViewer } from "../../src/flat/index.ts";
import { contextOf } from "../../src/gpu/context.ts";
import { plain, Viewer } from "../../src/index.ts";
import { sphere } from "../shapes.ts";
import { both, framed, opened, why } from "./staged.ts";

/** Hide the page and show it again. */
function hide(): void {
  for (const hidden of [true, false]) {
    Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }
}

/** The textures and renderbuffers alive on a canvas's context that were made after this call. */
function alive(canvas: HTMLCanvasElement): Set<object> {
  const gl = contextOf(canvas);
  const { createTexture, createRenderbuffer, deleteTexture, deleteRenderbuffer } = gl;
  const live = new Set<object>();
  const kept = <T extends object>(one: T): T => {
    live.add(one);
    return one;
  };
  gl.createTexture = () => kept(createTexture.call(gl));
  gl.createRenderbuffer = () => kept(createRenderbuffer.call(gl));
  gl.deleteTexture = (one) => {
    live.delete(one!);
    deleteTexture.call(gl, one);
  };
  gl.deleteRenderbuffer = (one) => {
    live.delete(one!);
    deleteRenderbuffer.call(gl, one);
  };
  return live;
}

/** What is left of a drawn frame's buffers when the page is hidden, and whether the next frame is the same picture. */
export async function hidden() {
  const viewer = opened();
  await viewer.ready();
  const live = alive(viewer.canvas);
  const material = plain.material({ values: { gloss: 0.5 } });
  const frame = framed(both(material), { outline: { colour: [0, 0, 0], width: 1.4 }, finish: { bloom: { threshold: 0.5, strength: 0.6 } } });
  viewer.draw(frame);
  const before = (await viewer.capture())!;
  const drawing = live.size > 0;
  hide();
  const left = [live.size];
  const picked = await viewer.pick(50, 80);
  const after = (await viewer.capture())!;
  hide();
  const refused = why(() => viewer.draw(framed(both({ ...material, values: { shine: 1 } }))));
  hide();
  left.push(live.size);
  return { drawing, left, picked, same: before.data.every((value, at) => value === after.data[at]), refused };
}

/** What a viewer leaves on a canvas that stays in the page after it. */
export async function disposed() {
  const [canvas, other] = [0, 1].map(() => document.createElement("canvas"));
  document.body.replaceChildren(canvas, other);
  const live = [canvas, other].map(alive);
  const viewer = new Viewer(canvas, { shadings: [plain] });
  viewer.mesh("one", sphere(1));
  viewer.texture("base", { format: "rgba8", width: 1, height: 1, srgb: true, data: new Uint8Array(4) });
  await viewer.ready();
  viewer.draw(framed([{ mesh: "one", material: plain.material({ base: "base" }) }]));
  viewer.dispose();
  const flat = new FlatViewer(other);
  flat.sheet("one", { format: "rgba8", srgb: true, width: 4, height: 4, levels: 1 });
  await flat.ready();
  flat.dispose();
  return { left: live.map(({ size }) => size), lost: contextOf(canvas).isContextLost() };
}

/** Which sheets a flat viewer still has as others are shown, and after its page is hidden. */
export async function sheets() {
  const canvas = document.createElement("canvas");
  document.body.replaceChildren(canvas);
  const viewer = new FlatViewer(canvas);
  await viewer.ready();
  const has = (name: string, side = 2048) => {
    viewer.sheet(name, { format: "rgba8", srgb: true, width: side, height: side, levels: 1 });
    return viewer.lacks(0) === null;
  };
  const show = (name: string, side = 2048) => {
    if (!has(name, side)) viewer.levels("file", 0, new Uint8Array(side * side * 4));
  };
  for (const name of ["a", "b", "c", "d", "e"]) show(name);
  const kept = ["b", "c", "d", "e", "a"].filter((name) => has(name));
  show("small", 4);
  show("large", 4096);
  show("small", 4);
  const large = has("large", 4096);
  show("shown");
  show("small", 4);
  show("shown");
  hide();
  const still = viewer.lacks(0) === null;
  const small = has("small", 4);
  canvas.remove();
  viewer.dispose();
  return { kept, large, still, small, lost: canvas.getContext("webgl2")!.isContextLost() };
}
