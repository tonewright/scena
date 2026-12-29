import { expect, it } from "vitest";

import { withoutComments } from "../../src/glsl/within.ts";

it("keeps shader positions and division across line and block comments", () => {
  expect(withoutComments("a/b;//x\n/*y\n//z*/c/**/d")).toBe("a/b;   \n   \n     c    d");
});

it("ignores the rest of an unfinished comment while collecting shader names", () => {
  expect(withoutComments("x/*y\nz")).toBe("x   \n ");
  expect(withoutComments("x//y")).toBe("x   ");
});
