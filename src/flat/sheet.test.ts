import { expect, it } from "vitest";

import { bytesOf, chainOf, levelFor, type Sheet } from "./sheet.ts";

const BC7: Sheet = { format: "bc7", srgb: true, width: 16, height: 8, levels: 5 };

it("a sheet's levels take the bytes its format stores them in, never less than a block", () => {
  expect([0, 1, 2, 3, 4].map((level) => bytesOf(BC7, level))).toEqual([128, 32, 16, 16, 16]);
  expect(bytesOf({ ...BC7, format: "r8" }, 1)).toBe(32);
});

it("a view draws from the largest level its scale needs, of those the file has or its size does", () => {
  expect([0.5, 1, 1.9, 2, 8, 1000].map((scale) => levelFor(BC7, scale))).toEqual([0, 0, 0, 1, 3, 4]);
  expect(chainOf({ ...BC7, levels: 1, width: 1023 })).toBe(10);
});
