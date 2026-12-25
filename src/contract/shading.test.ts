import { describe, expect, it } from "vitest";

import { shading } from "./shading.ts";

const shade = "vec3 shade(Surface s, Light l) { return s.colour; }";

describe("a shading", () => {
  it("makes materials that wear it", () => {
    const silk = shading({ name: "silk", textures: ["weave"], values: { gloss: "float" }, shade });
    expect(silk.material({ base: "skirt", textures: { weave: "twill" }, values: { gloss: 0.4 } })).toEqual({ shading: "silk", base: "skirt", textures: { weave: "twill" }, values: { gloss: 0.4 } });
    // @ts-expect-error: a value it does not declare is refused as it is typed.
    silk.material({ values: { glos: 0.4 } });
    // @ts-expect-error: and so is a texture.
    silk.material({ textures: { wave: "twill" } });
  });

  it.each([
    [{ textures: ["Weave"] }, "names something Weave"],
    [{ textures: ["scene"] }, "names a texture scene, which is a word of Scena's"],
    [{ textures: ["a", "a"] }, "names a texture twice"],
    [{ textures: Array.from({ length: 12 }, (_, at) => `t${at}`) }, "reads 12 textures, and 11 is the most"],
    [{ values: { much: "double" } }, "says much is a double"],
    [{ values: { much: "vec2[0]" } }, "says much is a vec2[0]"],
    [{ shade: "vec4 shade() {}" }, "has no `vec3 shade(Surface s, Light l)`"],
    [{ surface: "void bend() {}" }, "has a surface with no `void surface(inout Surface s)`"],
  ])("is refused at once, in words, for %o", (wrong, why) => {
    expect(() => shading({ name: "silk", shade, ...(wrong as object) })).toThrow(`The shading silk ${why}`);
  });
});
