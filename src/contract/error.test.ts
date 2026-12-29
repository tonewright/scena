import { expect, it } from "vitest";
import { ScenaError } from "./error.ts";

it("keeps the driver log and cause out of structured diagnostics", () => {
  const cause = new Error("private");
  const error = new ScenaError("Compilation failed.\nDriver details", { code: "SHADER_COMPILE", cause });
  expect(error.cause).toBe(cause);
  expect(JSON.parse(JSON.stringify(error))).toEqual({
    level: "error", source: "scena", code: "SHADER_COMPILE", message: "Compilation failed.",
  });
});
