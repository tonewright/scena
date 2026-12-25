import { orbit, plain, shading, Viewer, type Frame } from "../../src/index.ts";
import { sphere } from "../shapes.ts";
import { both, flat, framed, middle, opened } from "./trials.ts";

const pause = (ms: number) => new Promise((then) => setTimeout(then, ms));

const TOO_WIDE = shading({ name: "plain", values: { all: "vec4[4200]" }, shade: "vec3 shade(Surface s, Light l) { return material.all[0].rgb; }" });

/** What a call was refused with. */
function why(then: () => unknown): string {
  try {
    then();
    return "it was taken";
  } catch (error) {
    return (error as Error).message;
  }
}

/** How many numbers of a frame are others in a viewer that has drawn nothing else. */
async function apart(viewer: Viewer, frame: Frame): Promise<number> {
  viewer.draw(frame);
  const now = (await viewer.capture())!.data;
  const fresh = opened([plain], true);
  await fresh.ready();
  fresh.draw(frame);
  const then = (await fresh.capture())!.data;
  fresh.canvas.remove();
  fresh.dispose();
  return now.reduce((off, one, at) => off + (one === then[at] ? 0 : 1), 0);
}

export async function grown() {
  const viewer = opened();
  const red = flat("look", "vec3(1.0, 0.0, 0.0)");
  viewer.shading(red);
  await viewer.ready();
  viewer.draw(framed(both(red.material()), { finish: { tone: false } }));
  const heir = shading({ name: "look", values: { glow: "vec3" }, shade: "vec3 shade(Surface s, Light l) { return material.glow; }" });
  viewer.shading(heir);
  viewer.draw(framed(both(heir.material({ values: { glow: [0, 0, 1] } })), { finish: { tone: false } }));
  const meanwhile = await middle(viewer);
  await viewer.ready();
  return { meanwhile, then: await middle(viewer) };
}

export async function unharmed() {
  const viewer = opened();
  await viewer.ready();
  const frame = framed(both(), { outline: { colour: [0, 0, 0], width: 1 } });
  viewer.draw(frame);
  const thrown = why(() => viewer.draw(framed([{ mesh: "left", material: { shading: "plain", values: { shine: 1 } } }])));
  const turned = framed(both(), { outline: { colour: [0, 0, 0], width: 1 }, camera: orbit.camera(orbit.turn(orbit.frame(viewer.box("left", "right")!, { width: 200, height: 160 }), 0.2, 0), 1.25, viewer.box("left", "right")!) });
  const afterThrow = await apart(viewer, turned);

  viewer.keys("left", [{ name: "up", vertices: Uint32Array.from({ length: 200 }, (_, at) => at), deltas: new Float32Array(600).fill(0.3) }]);
  viewer.draw({ ...turned, morphs: { left: new Map([["up", 1]]) } });
  viewer.keys("left", []);
  const afterKeys = await apart(viewer, turned);

  const wide = why(() => viewer.shading(TOO_WIDE));
  await viewer.ready();
  return { thrown, afterThrow, afterKeys, wide, afterWide: await apart(viewer, frame) };
}

export async function sized() {
  const viewer = opened();
  await viewer.ready();
  viewer.draw(framed(both()));
  const { style } = viewer.canvas;
  style.display = "none";
  await pause(100);
  const hidden = viewer.draw(framed(both(plain.material({ colour: [0, 1, 0] }))));
  const drawn = new Promise<boolean>((then) => {
    viewer.drawn(() => then(true));
    setTimeout(() => then(false), 5000);
  });
  style.display = "block";
  const shown = await drawn;

  const bare = document.createElement("canvas");
  document.body.replaceChildren(bare);
  new Viewer(bare, { shadings: [plain] });
  await pause(100);
  const first = [bare.clientWidth, bare.clientHeight];
  await pause(300);
  return { hidden, shown, first, later: [bare.clientWidth, bare.clientHeight] };
}

export async function absent() {
  const viewer = opened();
  await viewer.ready();
  viewer.mesh("left", sphere(0.5));
  const missing = viewer.missing(framed([{ mesh: "left", material: plain.material({ base: "bark" }) }, { mesh: "nobody", material: { shading: "moss" } }]));
  viewer.dispose();
  return { missing, ready: await viewer.ready().then(() => "it was", (error: Error) => error.message), capture: await viewer.capture() };
}
