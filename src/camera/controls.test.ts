import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { controls } from "./controls.ts";

const box = { min: [-1, -1, 0], max: [1, 1, 2] } as const;
const frames = new Map<number, FrameRequestCallback>();
let time = 0;
let token = 0;

beforeEach(() => {
  time = 0;
  vi.spyOn(performance, "now").mockImplementation(() => time);
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
    frames.set(++token, run);
    return token;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
});
afterEach(() => {
  frames.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function tick(ms: number) {
  time += ms;
  for (const [id, run] of [...frames]) {
    frames.delete(id);
    run(time);
  }
}

function mount(smoothZoom?: () => boolean) {
  const element = Object.assign(new EventTarget(), {
    style: { touchAction: "" }, clientHeight: 640, setPointerCapture() {},
  });
  const camera = controls(element as unknown as HTMLElement, box, () => {}, { smoothZoom });
  function wheel(deltaY: number, deltaMode = 0) {
    const event = Object.assign(new Event("wheel", { cancelable: true }), { deltaY, deltaMode });
    element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  }
  return { camera, wheel, element };
}

it("keeps immediate zoom by default and normalizes line and page units", () => {
  const { camera, wheel } = mount();
  wheel(1, 2);
  wheel(-40, 1);
  expect(camera.orbit.distance).toBeCloseTo(1, 10);
  wheel(100);
  expect(camera.orbit.distance).toBeCloseTo(Math.exp(0.12), 10);
  expect(frames.size).toBe(0);
});

it("accumulates wheel steps on a single curve while keeping the orbit centre", () => {
  const { camera, wheel } = mount(() => true);
  const start = camera.orbit;
  wheel(-100);
  expect(camera.orbit).toBe(start);
  tick(16);
  const first = camera.orbit.distance;
  expect(first).toBeLessThan(1);
  expect(first).toBeGreaterThan(Math.exp(-0.12));
  wheel(-100);
  wheel(-100);
  expect(frames.size).toBe(1);
  const end = Math.exp(-0.36);
  for (let i = 0; i < 15; i++) {
    const last = camera.orbit.distance;
    tick(16);
    expect(camera.orbit.distance).toBeLessThanOrEqual(last);
    expect(camera.orbit.distance).toBeGreaterThanOrEqual(end - 1e-10);
  }
  expect(camera.orbit.distance).toBeCloseTo(end, 10);
  expect(camera.orbit.target).toBe(start.target);
  expect(frames.size).toBe(0);
});

it("keeps moving when input arrives immediately before each frame", () => {
  const { camera, wheel } = mount(() => true);
  wheel(1);
  for (let i = 0; i < 20; i++) {
    const last = camera.orbit.distance;
    time += 8;
    wheel(1);
    tick(0);
    expect(camera.orbit.distance).toBeGreaterThan(last);
  }
  tick(200);
  expect(camera.orbit.distance).toBeCloseTo(Math.exp(21 * 0.0012), 10);
});

it("changes direction from the visible distance and applies a changed motion preference", () => {
  let smooth = true;
  const { camera, wheel } = mount(() => smooth);
  wheel(-300);
  tick(16);
  const near = camera.orbit.distance;
  wheel(10);
  tick(16);
  expect(camera.orbit.distance).toBeGreaterThan(near);
  smooth = false;
  tick(16);
  expect(camera.orbit.distance).toBeCloseTo(near * Math.exp(0.012), 10);
  expect(frames.size).toBe(0);
});

it.each(["drag", "focus", "set", "dispose"])("cancels the wheel on %s", (action) => {
  const { camera, wheel, element } = mount(() => true);
  wheel(200);
  tick(16);
  if (action === "drag") element.dispatchEvent(new Event("pointerdown"));
  if (action === "focus") camera.focus(box);
  if (action === "set") camera.orbit = { ...camera.orbit, distance: 0.6 };
  if (action === "dispose") camera.dispose();
  expect(frames.size).toBe(0);
});
