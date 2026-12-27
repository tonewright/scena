import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Loop } from "./loop.ts";

let frames: ((now: number) => void)[];
const frame = (now: number) => frames.splice(0).forEach((run) => run(now));

beforeEach(() => {
  frames = [];
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (run: (now: number) => void) => frames.push(run));
  vi.stubGlobal("cancelAnimationFrame", () => void frames.splice(0));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("draws once per frame however often it is asked, by a step too", () => {
  const drawn: number[] = [];
  const loop = new Loop((now) => drawn.push(now));
  loop.ask();
  loop.ask();
  frame(1);
  frame(2);
  expect(drawn).toEqual([1]);
  const stop = loop.every(50, () => loop.ask());
  frame(3);
  frame(4);
  expect(drawn).toEqual([1, 3]);
  vi.advanceTimersByTime(50);
  frame(5);
  stop();
  vi.advanceTimersByTime(500);
  frame(6);
  expect(drawn).toEqual([1, 3, 5]);
});

it("draws nothing once it is stopped, and can be asked again after a step that threw", () => {
  let drawn = 0;
  const loop = new Loop(() => drawn++);
  loop.every(50, () => {
    throw new Error("no");
  });
  expect(() => frame(1)).toThrow("no");
  loop.ask();
  frame(2);
  expect(drawn).toBe(1);
  loop.ask();
  loop.stop();
  loop.every(50, () => loop.ask());
  vi.advanceTimersByTime(500);
  frame(3);
  expect(drawn).toBe(1);
});
