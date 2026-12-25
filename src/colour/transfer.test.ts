import { expect, it } from "vitest";

import { css, toLinear, toSrgb } from "./transfer.ts";

it("a colour goes from sRGB to linear light and back, and is read from CSS", () => {
  for (const stored of [0, 0.02, 0.5, 1]) expect(toSrgb(toLinear(stored))).toBeCloseTo(stored, 6);
  expect(toLinear(0.5)).toBeCloseTo(0.21404, 5);
  expect(css("#f80")).toEqual(css("#FF8800"));
  expect(css("#f80")[1]).toBeCloseTo(0.24620, 5);
  expect(() => css("red")).toThrow("write #rgb or #rrggbb");
});
