import { describe, expect, it } from "vitest";

import { layer } from "../contract/shading.ts";
import { textWithin } from "./within.ts";

const film = layer({ name: "film", textures: ["wave"], values: { deep: "float" }, scene: { now: "float" }, facts: { damp: "float" }, surface: "void surface(inout Surface s, Light l) {}" });

const read = (surface: string) => textWithin({ ...film, surface }, surface);

describe("a layer's text beside a look's", () => {
  it("names what it declares and what it reads as its own within it, and leaves Scena's words and its lines", () => {
    expect(read(`// wave and swell are its own
const float TIGHT = 4.0;
float swell(vec2 at) { return texture(wave, at).r * TIGHT; }
void surface(inout Surface s, Light l) {
  if (has_wave) s.colour *= swell(s.uv + scene.now) * material.deep * facts.damp;
}`)).toBe(`// wave and swell are its own
const float film_TIGHT = 4.0;
float film_swell(vec2 at) { return texture(film_wave, at).r * film_TIGHT; }
void film_surface(inout Surface s, Light l) {
  if (has_film_wave) s.colour *= film_swell(s.uv + scene.film_now) * material.film_deep * facts.damp;
}`);
  });

  it("keeps a struct's members, which are read behind a dot, whatever else is called so", () => {
    expect(read("struct Place { vec2 at; float wave; Bead bead; };\nstruct Bead { float round; };\nfloat bead(Place p) { return p.wave + p.bead.round; }"))
      .toBe("struct film_Place { vec2 at; float wave; film_Bead bead; };\nstruct film_Bead { float round; };\nfloat film_bead(film_Place p) { return p.wave + p.bead.round; }");
  });

  it.each([
    ["const float TIGHT = f(2.0, 1.0), WIDE = 4.0;", "const float film_TIGHT = f(2.0, 1.0), film_WIDE = 4.0;"],
    ["float wet, glow;", "float film_wet, film_glow;"],
    ["const float[2] W = float[2](1.0, 2.0);", "const float[2] film_W = float[2](1.0, 2.0);"],
    ["struct hit { float far; } first;\nhit trace(vec3 from) { return first; }", "struct film_hit { float far; } film_first;\nfilm_hit film_trace(vec3 from) { return film_first; }"],
    ["void f() {\n#define TAPS 4\n  int i = TAPS;\n}", "void film_f() {\n#define film_TAPS 4\n  int i = film_TAPS;\n}"],
    ["precision highp float;\nfloat _seed = 1.0;", "precision highp float;\nfloat film_x_seed = 1.0;"],
    ["#define OF(name) material.name\nfloat much;", "#define film_OF(name) material.name\nfloat film_much;"],
  ])("finds what %s declares", (text, then) => {
    expect(read(text)).toBe(then);
  });
});
