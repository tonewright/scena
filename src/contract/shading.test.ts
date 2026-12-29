import { describe, expect, it } from "vitest";

import { layer, layered, shading } from "./shading.ts";

const shade = "vec3 shade(Surface s, Light l) { return s.colour; }";

describe("a shading", () => {
  it("makes its materials", () => {
    const silk = shading({ name: "silk", textures: ["weave"], values: { gloss: "float" }, shade });
    expect(silk.material({ base: "skirt", textures: { weave: "twill" }, values: { gloss: 0.4 } })).toEqual({ shading: "silk", base: "skirt", textures: { weave: "twill" }, values: { gloss: 0.4 } });
    // @ts-expect-error: a value the shading does not declare.
    silk.material({ values: { glos: 0.4 } });
    // @ts-expect-error: a texture it does not declare.
    silk.material({ textures: { wave: "twill" } });
  });

  it.each([
    [{ textures: ["Weave"] }, "names something Weave"],
    [{ textures: ["scene"] }, "names a texture scene, which is a reserved name"],
    [{ textures: ["a", "a"] }, "names a texture twice"],
    [{ textures: Array.from({ length: 12 }, (_, at) => `t${at}`) }, "reads 12 textures, and 11 is the most"],
    [{ values: { much: "double" } }, "declares much as double"],
    [{ values: { much: "vec2[0]" } }, "declares much as vec2[0]"],
    [{ facts: { damp: "float[2]" } }, "declares the fact damp as float[2], and a fact cannot be an array"],
    [{ outline: "vec3 line() {}" }, "has an outline with no `vec3 outline(Surface s, vec3 line)`"],
    [{ shade: "vec4 shade() {}" }, "has no `vec3 shade(Surface s, Light l)`"],
    [{ surface: "void bend() {}" }, "has a surface with no `void surface(inout Surface s, Light l)`"],
  ])("is refused at once, in words, for %o", (wrong, why) => {
    expect(() => shading({ name: "silk", shade, ...(wrong as object) })).toThrow(`The shading silk ${why}`);
  });
});

describe("a shading with layers", () => {
  const surface = "void surface(inout Surface s, Light l) {}";
  const silk = shading({ name: "silk", textures: ["mask"], values: { gloss: "float" }, facts: { damp: "float" }, shade });
  const oil = layer({ name: "oil", textures: ["mask"], values: { deep: "float" }, facts: { damp: "float" }, surface });

  it("is a new shading with separate names for each layer, and uses the base shading until it compiles", () => {
    const oiled = layered(silk, oil);
    expect(oiled).toMatchObject({ name: "silk+oil", look: "silk", until: "silk", textures: ["mask", "oil_mask"] });
    expect(oiled.material({ base: "skirt", values: { gloss: 0.4 } }, { oil: { textures: { mask: "spill" }, values: { deep: 2 } } }))
      .toEqual({ shading: "silk+oil", base: "skirt", textures: { oil_mask: "spill" }, values: { gloss: 0.4, oil_deep: 2 } });
    // @ts-expect-error: a layer that is not on this shading.
    expect(() => oiled.material({}, { snow: {} })).toThrow("The shading silk+oil has no layer snow");
    // @ts-expect-error: a value the layer does not declare.
    oiled.material({}, { oil: { values: { gloss: 2 } } });
  });

  it("takes more layers later, and works on any shading of a list", () => {
    const wax = layer({ name: "wax", surface });
    expect(layered(layered(silk, oil), wax)).toMatchObject({ name: "silk+oil+wax", look: "silk", until: "silk+oil", textures: ["mask", "oil_mask"] });
    const plush = shading({ name: "plush", values: { deep: "float" }, shade });
    expect([silk, plush].map((look) => layered(look, oil).name)).toEqual(["silk+oil", "plush+oil"]);
  });

  it("checks texture names after adding the layer prefix", () => {
    const contact = layer({ name: "contact", textures: ["shadow"], surface });
    expect(() => layered(silk, contact)).toThrow("names a texture contact_shadow, which is a reserved name");
  });

  it("is refused for a layer used twice, a name used for two things, a fact with two types, or too many textures", () => {
    // @ts-expect-error: a shading without layers takes no layer values.
    expect(() => silk.material({}, { oil: {} })).toThrow("The shading silk has no layer oil");
    expect(() => layered(shading({ name: "tar", values: { oil_deep: "float" }, shade }), oil)).toThrow("The shading tar+oil already names something oil_deep, which is what deep of its layer oil becomes");
    expect(() => layer({ name: "thin_oil", surface })).toThrow("The layer thin_oil is not a valid layer name");
    expect(() => layered(silk, oil, oil)).toThrow("The shading silk+oil+oil uses one name twice");
    expect(() => layered(silk, layer({ name: "wax", facts: { damp: "vec2" }, surface }))).toThrow("declares the fact damp as float, and its layer wax as vec2");
    expect(() => layered(silk, layer({ name: "wax", textures: Array.from({ length: 11 }, (_, at) => `t${at}`), surface }))).toThrow("reads 12 textures, and 11 is the most");
  });
});
