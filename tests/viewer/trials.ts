import { css, orbit, plain, layer, layered, shading, STUDIO, Viewer, type Box, type Draw, type Frame, type Shading } from "../../src/index.ts";
import { sphere, texels } from "../shapes.ts";

const SIZE = { width: 200, height: 160 };

export const flat = (name: string, colour: string, more = "") => shading({ name, shade: `vec3 shade(Surface s, Light l) { ${more} return ${colour}; }` });

/** `beside` leaves the canvases before it in the page. */
export function opened(shadings: readonly Shading[] = [plain], beside = false): Viewer {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = `display: block; width: ${SIZE.width}px; height: ${SIZE.height}px`;
  if (!beside) document.body.replaceChildren();
  document.body.append(canvas);
  const viewer = new Viewer(canvas, { shadings, scale: 1 });
  viewer.mesh("left", sphere(0.8, [1, 0, 0], 16));
  viewer.mesh("right", sphere(0.8, [-1, 0, 0], 16));
  return viewer;
}

const WHOLE: Box = { min: [-1.8, -0.8, -0.8], max: [1.8, 0.8, 0.8] };

export function framed(draws: readonly Draw[], more: Partial<Frame> = {}): Frame {
  return { draws, camera: orbit.camera(orbit.frame(WHOLE, SIZE), SIZE.width / SIZE.height, WHOLE), light: STUDIO, ...more };
}

export const both = (material = plain.material()): Draw[] => [{ mesh: "left", id: 7, material }, { mesh: "right", id: 70000, material }];

export async function middle(viewer: Viewer): Promise<number[]> {
  const { width, height, data } = (await viewer.capture())!;
  const at = (Math.floor(height / 2) * width + Math.floor(width * 0.25)) * 4;
  return [...data.subarray(at, at + 4)];
}

/** How many of each call a context is asked while `then` runs. */
function counted(viewer: Viewer, then: () => void): Record<string, number> {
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

export async function picks() {
  const viewer = opened();
  await viewer.ready();
  viewer.draw(framed(both()));
  const at = (point: readonly [number, number, number]) => viewer.project("left", point)!;
  const [left, right, none] = [at([1, 0, 0]), at([-1, 0, 0]), [2, 2] as const];
  const answers = await Promise.all([left, right, none].map(([x, y]) => viewer.pick(x, y)));
  const { from, along } = viewer.ray("left", ...left)!;
  const near = (1 - from[0]) * along[0] + (0 - from[1]) * along[1] + (0 - from[2]) * along[2];
  const off = Math.hypot(...from.map((n, axis) => n + along[axis] * near - [1, 0, 0][axis]));
  const place = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 5, 1]);
  return { answers, sides: left[0] < right[0], off, box: viewer.box("left", { mesh: "right", place }), none: viewer.box("nobody") };
}

/** What each kind of change makes a frame do again. */
export async function work() {
  const bare = flat("bare", "s.colour");
  const viewer = opened([plain, bare]);
  await viewer.ready();
  const outline = { colour: css("#000"), width: 1 };
  const [camera, turned] = [0, 0.1].map((by) => orbit.camera(orbit.turn(orbit.frame(WHOLE, SIZE), by, 0), 1.25, WHOLE));
  const material = plain.material();
  viewer.keys("left", [{ name: "up", vertices: new Uint32Array([0, 1, 2]), deltas: new Float32Array(9).fill(0.1) }]);
  const draw = (more: Partial<Frame> = {}, draws = both(material)) => counted(viewer, () => {
    if (!viewer.draw(framed(draws, { camera, outline, ...more }))) throw new Error("nothing was drawn");
  });
  draw();
  return {
    same: draw(),
    lit: draw({}, both(material).map((one, at) => ({ ...one, tint: at === 0 ? { colour: css("#f00"), share: 0.5 } : undefined }))),
    turned: draw({ camera: turned }),
    reshaped: draw({ camera: turned, morphs: { left: new Map([["up", 1]]) } }),
    bare: draw({ camera: turned, outline: undefined }, both(bare.material())),
  };
}

export async function replaced() {
  const viewer = opened();
  const [red, green, broken] = [flat("look", "vec3(1.0, 0.0, 0.0)"), flat("look", "vec3(0.0, 1.0, 0.0)"), flat("look", "vec3(nothing)")];
  viewer.shading(red);
  const frame = framed(both(red.material()), { finish: { tone: false } });
  viewer.frames(() => frame);
  const first = await middle(viewer);
  viewer.shading(green);
  const kept = viewer.draw(frame);
  await viewer.ready(["look"]);
  const second = await middle(viewer);
  viewer.shading(broken);
  const why = await viewer.ready(["look"]).then(() => "it compiled", (error: Error) => `${error.name}: ${error.message}`);
  return { first, kept, second, why, after: await middle(viewer) };
}

/** A look and a layer that call everything alike, and a layer that cannot compile. */
export async function joined() {
  const names = "#define tight 20.0\nconst float A = 1.0, B = tight / 40.0;\n";
  const look = shading({ name: "look", values: { much: "float" }, shade: `${names}vec3 shade(Surface s, Light l) { return vec3(material.much * A, 0.0, 0.0); }` });
  const alike = layer({ name: "alike", values: { much: "float" }, shade: "const float A = 0.0, B = 1.0;\nvec3 shade(Surface s, Light l, vec3 under) { float tight = B; return under + vec3(A, material.much * tight, 0.0); }" });
  const broken = layer({ name: "broken", shade: "\nvec3 shade(Surface s, Light l, vec3 under) { return vec3(nothing); }" });
  const [good, bad] = [layered(look, alike), layered(look, broken)];
  const viewer = opened([look, good, bad]);
  await viewer.ready(["look+alike"]);
  viewer.draw(framed(both(good.material({ values: { much: 1 } }, { alike: { values: { much: 1 } } })), { finish: { tone: false } }));
  return { drawn: await middle(viewer), why: await viewer.ready(["look+broken"]).then(() => "it compiled", (error: Error) => error.message) };
}

export async function until() {
  const viewer = opened([]);
  const [quick, slow] = [flat("quick", "vec3(0.0, 0.0, 1.0)"), shading({ name: "slow", until: "quick", values: { much: "vec3" }, shade: "vec3 shade(Surface s, Light l) { return material.much; }" })];
  viewer.shading(quick);
  await viewer.ready();
  viewer.shading(slow);
  const frame = framed(both(slow.material({ values: { much: [1, 1, 0] } })), { finish: { tone: false } });
  const drawn = viewer.draw(frame);
  await viewer.ready();
  await new Promise<void>((then) => viewer.drawn(then));
  return { drawn, then: await middle(viewer) };
}

export async function handedBack() {
  const viewer = opened();
  const data = texels(4, 4, () => [0, 255, 0, 255]);
  viewer.texture("green", { format: "rgba8", width: 4, height: 4, data, drawn: [2, 2], srgb: true });
  data.fill(0);
  await viewer.ready();
  viewer.draw(framed(both(plain.material({ base: "green" })), { show: "unlit" }));
  return middle(viewer);
}

export async function veiled() {
  const viewer = opened();
  await viewer.ready();
  viewer.draw(framed(both(plain.material({ opacity: 0.5 })), { show: "unlit" }));
  return middle(viewer);
}

export async function refused() {
  const viewer = opened();
  await viewer.ready();
  const why = (then: () => unknown) => {
    try {
      then();
      return "it was taken";
    } catch (error) {
      return (error as Error).message;
    }
  };
  const wide = shading({ name: "wide", values: { all: "vec4[4200]" }, shade: "vec3 shade(Surface s, Light l) { return material.all[0].rgb; }" });
  return {
    unknown: why(() => viewer.draw(framed([{ mesh: "left", material: { shading: "nobody" } }]))),
    value: why(() => viewer.draw(framed([{ mesh: "left", material: { shading: "plain", values: { shine: 1 } } }]))),
    uneven: why(() => viewer.mesh("bad", { ...sphere(1, [0, 0, 0], 4), uvs: new Float32Array(3) })),
    texture: why(() => viewer.texture("bad", { format: "rgba8", width: 4, height: 4, srgb: true, data: new Uint8Array(8) })),
    outside: why(() => {
      viewer.texture("dot", { format: "rgba8", width: 2, height: 2, srgb: true, data: texels(2, 2, () => [0, 0, 0, 255]) });
      viewer.texels("dot", { x: 1, y: 0, width: 2, height: 1 }, new Uint8Array(8));
    }),
    narrow: why(() => viewer.texture("bad", { format: "bc7", width: 6, height: 4, srgb: true, data: new Uint8Array(32) })),
    levels: why(() => viewer.texture("bad", { format: "rgba8", width: 4, height: 4, levels: 9, srgb: true, data: new Uint8Array(999) })),
    key: why(() => viewer.keys("left", [{ name: "far", vertices: new Uint32Array([9999]), deltas: new Float32Array(3) }])),
    wide: why(() => viewer.shading(wide)),
    absent: why(() => viewer.draw(framed([{ mesh: "nobody", material: plain.material() }]))),
  };
}

export async function lost() {
  const viewer = opened();
  const frame = framed(both(plain.material({ colour: css("#fff") })));
  viewer.frames(() => frame);
  const before = await middle(viewer);
  const back = new Promise<void>((then) => viewer.restored(then));
  const context = viewer.canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
  context.loseContext();
  await new Promise((then) => setTimeout(then, 50));
  viewer.mesh("left", sphere(0.5));
  const during = viewer.draw(frame);
  context.restoreContext();
  await back;
  viewer.mesh("left", sphere(0.8, [1, 0, 0], 16));
  return { before, during, after: await middle(viewer) };
}

export async function resized() {
  const viewer = opened();
  let asked = 0;
  viewer.frames(({ aspect }) => {
    asked++;
    return framed(both(), { camera: orbit.camera(orbit.frame(WHOLE, SIZE), aspect, WHOLE) });
  });
  await viewer.capture();
  const before = [viewer.canvas.width, viewer.canvas.height];
  const next = new Promise<void>((then) => viewer.drawn(then));
  viewer.canvas.style.width = "300px";
  await next;
  viewer.changed();
  viewer.changed();
  const held = asked;
  await new Promise<void>((then) => viewer.drawn(then));
  return { before, after: [viewer.canvas.width, viewer.canvas.height], times: asked - held };
}
