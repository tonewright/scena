import { layer, layered, plain, Viewer, WorkerViewer, type ScenaError } from "../../src/index.ts";
import { sphere } from "../shapes.ts";
import { both, framed, opened } from "./staged.ts";

function spawn() {
  return new Worker(new URL("./drawing.worker.ts", import.meta.url), { type: "module" });
}

function remote(onFailure: (reason: ScenaError) => void) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "width:200px;height:160px";
  document.body.append(canvas);
  const worker = spawn();
  return new WorkerViewer(canvas, worker, onFailure, { shadings: [plain], scale: 1 });
}

function drawn(viewer: WorkerViewer) {
  return new Promise<void>(resolve => {
    const off = viewer.drawn(() => { off(); resolve(); });
  });
}

export async function workerFrames() {
  const available = await WorkerViewer.supported(spawn);
  const direct = opened();
  const failures: string[] = [];
  const viewer = remote(reason => failures.push(reason.code));
  try {
    const glow = layer({ name: "shine", shade: "vec3 shade(Surface s, Light l, vec3 under) { return under * 0.6; }" });
    const look = layered(plain, glow);
    const frame = framed(both(look.material()));
    const left = sphere(0.8, [1, 0, 0], 16);
    viewer.mesh("left", left);
    viewer.mesh("right", sphere(0.8, [-1, 0, 0], 16));
    for (const target of [viewer, direct]) target.shading(look);
    await Promise.all([viewer.ready(), direct.ready()]);
    direct.draw(frame);
    const first = drawn(viewer);
    viewer.frames(() => frame);
    await first;
    const point = direct.project("left", [1, 0, 0])!;
    const expected = await direct.capture();
    const actual = await viewer.capture();
    const same = !!expected && !!actual && expected.data.length === actual.data.length &&
      expected.data.every((byte, i) => byte === actual.data[i]);
    await viewer.capture({ ...frame, draws: [] });
    const picked = await viewer.pick(...point);
    const resized = drawn(viewer);
    viewer.canvas.style.width = "250px";
    await resized;
    const picture = await viewer.capture();
    // A paused source falls back to the last frame for readback only.
    viewer.frames(() => null);
    let announcements = 0;
    const stop = viewer.drawn(() => announcements++);
    const paused = await viewer.capture();
    stop();
    const next = drawn(viewer);
    viewer.frames(() => ({ ...frame, draws: [] }));
    await next;
    return { available, announcements, paused: paused?.width, same, picked, empty: await viewer.pick(...point), width: picture?.width, failures,
      source: left.positions.length > 0, placed: JSON.stringify(viewer.box("left")) === JSON.stringify(direct.box("left")) };
  } finally {
    viewer.dispose();
    direct.dispose();
  }
}

export async function workerFailures() {
  const codes: string[] = [];
  const viewer = remote(reason => codes.push(reason.code));
  const code = (reason: ScenaError) => reason.code;
  try {
    viewer.keys("missing", []);
    const failed = await viewer.ready().catch(code);
    const other = remote(reason => codes.push(reason.code));
    const reading = other.ready().catch(code);
    other.dispose();
    return { failed, cancelled: await reading, codes };
  } finally {
    viewer.dispose();
  }
}

export async function resumeOffscreen() {
  const viewer = new Viewer(new OffscreenCanvas(200, 160), { scale: 1 });
  try {
    await viewer.ready();
    viewer.resize(200, 160);
    viewer.resize(0, 0);
    let count = 0;
    viewer.drawn(() => count++);
    viewer.frames(() => framed([]));
    await new Promise(requestAnimationFrame);
    const hidden = count;
    viewer.resize(200, 160);
    await new Promise(requestAnimationFrame);
    return { hidden, count };
  } finally {
    viewer.dispose();
  }
}
