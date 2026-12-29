import { expect, it } from "vitest";
import { checkFinish } from "./finish.ts";

it("rejects invalid bloom even when no knee was supplied", () => {
  const bloom = { threshold: 0, strength: 0, halo: 0 };
  checkFinish({ floor: 0, bloom });
  for (const field of ["threshold", "strength", "halo", "knee"]) {
    for (const value of [-1, NaN, Infinity]) {
      expect(() => checkFinish({ bloom: { ...bloom, [field]: value } })).toThrow(expect.objectContaining({ code: "INVALID_FINISH" }));
    }
  }
});

it("rejects nonfinite or negative reflection strengths", () => {
  for (const floor of [-1, NaN, Infinity]) expect(() => checkFinish({ floor })).toThrow(/Floor strength/);
});
