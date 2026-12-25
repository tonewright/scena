import { describe, expect, it } from "vitest";

import { layer, layered, shading } from "./shading.ts";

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
    [{ facts: { damp: "float[2]" } }, "says the fact damp is a row, float[2]"],
    [{ outline: "vec3 line() {}" }, "has an outline with no `vec3 outline(Surface s, vec3 line)`"],
    [{ shade: "vec4 shade() {}" }, "has no `vec3 shade(Surface s, Light l)`"],
    [{ surface: "void bend() {}" }, "has a surface with no `void surface(inout Surface s, Light l)`"],
  ])("is refused at once, in words, for %o", (wrong, why) => {
    expect(() => shading({ name: "silk", shade, ...(wrong as object) })).toThrow(`The shading silk ${why}`);
  });
});

describe("a look with layers over it", () => {
  const surface = "void surface(inout Surface s, Light l) {}";
  const silk = shading({ name: "silk", textures: ["mask"], values: { gloss: "float" }, facts: { damp: "float" }, shade });
  const oil = layer({ name: "oil", textures: ["mask"], values: { deep: "float" }, facts: { damp: "float" }, surface });

  it("is a shading of its own, each name a layer's own within it, with the look worn meanwhile", () => {
    const oiled = layered(silk, oil);
    expect(oiled).toMatchObject({ name: "silk+oil", look: "silk", until: "silk", textures: ["mask", "oil_mask"] });
    expect(oiled.material({ base: "skirt", values: { gloss: 0.4 } }, { oil: { textures: { mask: "spill" }, values: { deep: 2 } } }))
      .toEqual({ shading: "silk+oil", base: "skirt", textures: { oil_mask: "spill" }, values: { gloss: 0.4, oil_deep: 2 } });
    // @ts-expect-error: a layer that is not over it is refused as it is typed.
    expect(() => oiled.material({}, { snow: {} })).toThrow("The shading silk+oil wears no layer snow");
    // @ts-expect-error: and so is a value the layer does not declare.
    oiled.material({}, { oil: { values: { gloss: 2 } } });
  });

  it("takes more layers later, and any look of a list", () => {
    const wax = layer({ name: "wax", surface });
    expect(layered(layered(silk, oil), wax)).toMatchObject({ name: "silk+oil+wax", look: "silk", until: "silk+oil", textures: ["mask", "oil_mask"] });
    const plush = shading({ name: "plush", values: { deep: "float" }, shade });
    expect([silk, plush].map((look) => layered(look, oil).name)).toEqual(["silk+oil", "plush+oil"]);
  });

  it("is refused where one layer lies on it twice, a name comes to two things, two say a fact two ways, or together they read too many textures", () => {
    // @ts-expect-error: a look with none over it wears no layer.
    expect(() => silk.material({}, { oil: {} })).toThrow("The shading silk wears no layer oil");
    expect(() => layered(shading({ name: "tar", values: { oil_deep: "float" }, shade }), oil)).toThrow("The shading tar+oil names something oil_deep, as its layer oil's deep is called in it");
    expect(() => layer({ name: "thin_oil", surface })).toThrow("The layer thin_oil is no name for a layer");
    expect(() => layered(silk, oil, oil)).toThrow("The shading silk+oil+oil wears one name twice");
    expect(() => layered(silk, layer({ name: "wax", facts: { damp: "vec2" }, surface }))).toThrow("says damp is a float, and its layer wax a vec2");
    expect(() => layered(silk, layer({ name: "wax", textures: Array.from({ length: 11 }, (_, at) => `t${at}`), surface }))).toThrow("reads 12 textures, and 11 is the most");
  });
});
