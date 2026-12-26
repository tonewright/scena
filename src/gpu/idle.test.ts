import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Idle } from "./idle.ts";

const page = Object.assign(new EventTarget(), { hidden: false });
const turned = () => page.dispatchEvent(new Event("visibilitychange"));

beforeEach(() => {
  page.hidden = false;
  vi.useFakeTimers();
  vi.stubGlobal("document", page);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("calls once when not busy for its time, however often it was before", () => {
  const then = vi.fn();
  const idle = new Idle(100, then);
  for (let n = 0; n < 5; n++) {
    idle.busy();
    vi.advanceTimersByTime(60);
  }
  expect(then).toHaveBeenCalledTimes(0);
  vi.advanceTimersByTime(40);
  expect(then).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1000);
  expect(then).toHaveBeenCalledTimes(1);
  idle.busy();
  vi.advanceTimersByTime(100);
  expect(then).toHaveBeenCalledTimes(2);
  idle.busy();
  idle.dispose();
  turned();
  vi.advanceTimersByTime(1000);
  expect(then).toHaveBeenCalledTimes(2);
});

it("calls at once when the page is hidden, and after each change while it is", () => {
  const then = vi.fn();
  const idle = new Idle(100, then);
  idle.busy();
  page.hidden = true;
  turned();
  expect(then).toHaveBeenCalledTimes(1);
  turned();
  expect(then).toHaveBeenCalledTimes(1);
  idle.busy();
  vi.advanceTimersByTime(1);
  expect(then).toHaveBeenCalledTimes(2);
});
