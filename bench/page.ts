import { css, orbit, plain, STUDIO, Viewer, type Frame } from "../src/index.ts";
import { contextOf } from "../src/gpu/context.ts";
import { character, draws, keys, LAYERS, PARTS, pose, sheet } from "./model.ts";

/** The median of a frame's page time and GPU time, in milliseconds. */
export type Timed = { page: number; gpu: number };

export type Measured = {
  gpu: string;
  drawn: readonly [width: number, height: number];
  /** From an empty page to the first picture, compiling shaders and uploading everything. */
  open: number;
  /** The same model dropped and added again to the same viewer, until it is drawn. */
  reopen: number;
  /** The longest the page is held while the model is added. */
  held: number;
  highlight: Timed;
  orbit: Timed;
  pose: Timed;
  reshape: Timed;
  /** A pick's page time, and the time until its result arrives. */
  pick: { page: number; told: number };
};

type Timer = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };

const median = (of: number[]) => [...of].sort((a, b) => a - b)[Math.floor(of.length / 2)] ?? NaN;
const pause = (ms: number) => new Promise((then) => setTimeout(then, ms));

/** Start timing the page's turns. The function it returns stops, and gives the longest in milliseconds. */
function watched(): () => number {
  const turns = new MessageChannel();
  let [last, most] = [performance.now(), 0];
  const turn = () => {
    const now = performance.now();
    most = Math.max(most, now - last);
    last = now;
  };
  turns.port1.onmessage = () => {
    turn();
    turns.port2.postMessage(null);
  };
  turns.port2.postMessage(null);
  return () => {
    turn();
    turns.port1.close();
    return most;
  };
}

async function measure(frames: number): Promise<Measured> {
  const canvas = document.createElement("canvas");
  document.body.replaceChildren(canvas);
  const mesh = character();
  const sheets = [...Array.from({ length: LAYERS }, (_, at) => [`base${at}`, sheet(1024, true)] as const), ...[0, 1, 2, 3].map((at) => [`normal${at}`, sheet(512, false)] as const)];
  const materials = Array.from({ length: PARTS }, (_, at) => plain.material({ base: `base${at % LAYERS}`, textures: { normal: `normal${at % 4}` }, values: { gloss: (at % 6) / 6 } }));

  const gl = contextOf(canvas);
  const drained = () => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  };
  const fill = (viewer: Viewer) => {
    viewer.mesh("character", mesh);
    for (const [name, one] of sheets) viewer.texture(name, one);
  };

  const begun = performance.now();
  const viewer = new Viewer(canvas, { shadings: [plain] });
  fill(viewer);
  const size = { width: canvas.clientWidth, height: canvas.clientHeight };
  const whole = viewer.box("character")!;
  const start = orbit.frame(whole, size);
  const still = orbit.camera(start, size.width / size.height, whole);
  const frame = (lit: number, more: Partial<Frame> = {}): Frame => ({ draws: draws(mesh.indices.length, materials, lit), camera: still, light: STUDIO, outline: { colour: css("#0e1013"), width: 1.4 }, finish: { bloom: { threshold: 1.1, strength: 0.6 } }, ...more });
  await viewer.ready();
  viewer.draw(frame(-1));
  drained();
  const open = performance.now() - begun;

  viewer.drop({ meshes: ["character"], textures: sheets.map(([name]) => name) });
  const longest = watched();
  const again = performance.now();
  fill(viewer);
  await viewer.ready();
  const held = longest();
  viewer.draw(frame(-1));
  drained();
  const reopen = performance.now() - again;

  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2") as Timer | null;
  const timed = async (step: (n: number) => Frame): Promise<Timed> => {
    const page: number[] = [];
    const queries: WebGLQuery[] = [];
    for (let n = 0; n < frames; n++) {
      const query = gl.createQuery();
      if (timer) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      const at = performance.now();
      viewer.draw(step(n));
      page.push(performance.now() - at);
      if (timer) gl.endQuery(timer.TIME_ELAPSED_EXT);
      queries.push(query);
      if (n % 4 === 3) await pause(4);
    }
    if (!timer) return { page: median(page), gpu: NaN };
    while (!queries.every((query) => gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE))) await pause(4);
    const gpu = queries.map((query) => (gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6);
    return { page: median(page), gpu: gl.getParameter(timer.GPU_DISJOINT_EXT) ? NaN : median(gpu) };
  };
  const highlight = await timed((n) => frame(n % PARTS));
  const turned = await timed((n) => frame(-1, { camera: orbit.camera(orbit.turn(start, n * 0.01, 0), size.width / size.height, whole) }));
  const poses = Array.from({ length: frames }, (_, n) => pose(n));
  const posed = await timed((n) => frame(-1, { poses: { character: poses[n] } }));
  viewer.keys("character", keys(mesh.positions.length / 3));
  const reshape = await timed((n) => frame(-1, { morphs: { character: new Map([["key0", (n + 1) / frames], ["key1", 1], ["key2", 1], ["key3", 1]]) } }));

  await viewer.pick(0, 0);
  const [asked, told]: number[][] = [[], []];
  for (let n = 0; n < frames; n++) {
    const at = performance.now();
    const answer = viewer.pick((n * 37) % size.width, (n * 53) % size.height);
    asked.push(performance.now() - at);
    await answer;
    told.push(performance.now() - at);
  }
  const named = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = named ? (gl.getParameter(named.UNMASKED_RENDERER_WEBGL) as string) : "unknown";
  viewer.dispose();
  return { gpu, drawn: [canvas.width, canvas.height], open, reopen, held, highlight, orbit: turned, pose: posed, reshape, pick: { page: median(asked), told: median(told) } };
}

declare global {
  interface Window {
    measure: typeof measure;
  }
}

window.measure = measure;
