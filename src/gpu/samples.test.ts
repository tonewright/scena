import { expect, it } from "vitest";
import { sampleCount } from "./samples.ts";

const counts = (...values: number[]) => new Int32Array(values);

it("uses the highest supported count common to coverage, colour and depth, capped at four", () => {
  expect(sampleCount(counts(4, 8), counts(8, 4), counts(4, 8))).toBe(4);
  expect(sampleCount(counts(8, 2), counts(4, 2), counts(4, 2))).toBe(2);
});

it("uses single-sample storage when the attachments have no common sample count", () => {
  expect(sampleCount(counts(4), counts(2), counts(4, 2))).toBe(0);
  expect(sampleCount(null, counts(4), counts(4))).toBe(0);
});
