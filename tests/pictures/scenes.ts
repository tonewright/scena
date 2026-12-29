import { css, GLTF, layer, layered, orbit, plain, shading, STUDIO, type Box, type Draw, type Frame, type Mesh, type Viewer } from "../../src/index.ts";
import { knot, placed, sphere, square, texels } from "../shapes.ts";

/** Adds a scene to a viewer and returns the frame to draw, on a canvas of `size` CSS pixels. */
export type Scene = (viewer: Viewer, size: { width: number; height: number }) => Frame;

const red = css("#d8483f");
const teal = css("#2f8f8b");
const paper = css("#e9e2d4");
const ink = css("#1c1a22");

const toon = shading({
  name: "toon",
  values: { deep: "vec3", steps: "float" },
  scene: { edge: "float" },
  shade: `
vec3 shade(Surface s, Light l) {
  float ndl = dot(s.normal, l.key);
  float day = min(smoothstep(0.0, scene.edge, ndl), step(0.5, reaches(ndl)));
  float high = step(0.94, dot(s.normal, normalize(l.key + s.toward)));
  float band = floor(day * material.steps + 0.5) / material.steps;
  return mix(material.deep, s.colour, band) + l.key_colour * high * day * 0.5;
}`,
});

const velvet = shading({
  name: "velvet",
  surface: `
void surface(inout Surface s, Light l) {
  float weave = sin(s.uv.x * 900.0) * sin(s.uv.y * 160.0);
  s.colour *= 0.92 + 0.08 * weave;
}`,
  shade: `
vec3 shade(Surface s, Light l) {
  float edge = 1.0 - max(dot(s.normal, s.toward), 0.0);
  float day = max(dot(s.normal, l.key), 0.0) * reaches(1.0);
  return s.colour * (0.12 + 0.35 * day) + s.colour * l.sky * 4.0 * pow(edge, 2.0) * (1.0 - closed());
}`,
});

/** The camera and light for a picture of `box`, seen from the front and `raised` above it. */
function facing(box: Box, size: { width: number; height: number }, raised = 0): Pick<Frame, "camera" | "light"> {
  return { camera: orbit.camera(orbit.turn(orbit.frame(box, size), 0, raised), size.width / size.height, box), light: STUDIO };
}

function seen(viewer: Viewer, { width, height }: { width: number; height: number }, meshes: readonly string[], turned = 0.45, raised = 0.12): Pick<Frame, "camera" | "light"> {
  const whole = viewer.box(...meshes)!;
  return { camera: orbit.camera(orbit.focus(orbit.turn(orbit.frame(whole, { width, height }), turned, raised), whole, { width, height }), width / height, whole), light: STUDIO };
}

const line = { colour: ink, width: 1.5 };

const wool = shading({
  name: "wool",
  textures: ["areas"],
  facts: { worn: "float" },
  surface: `
void surface(inout Surface s, Light l) {
  facts.worn = has_areas ? texture(areas, s.uv).r : 0.0;
  s.colour *= mix(1.0, 0.45, facts.worn);
}`,
  shade: `
vec3 shade(Surface s, Light l) {
  return s.colour * (0.25 + 0.9 * max(dot(s.normal, l.key), 0.0) * reaches(1.0));
}`,
  outline: `
vec3 outline(Surface s, vec3 line) {
  return facts.worn > 0.5 ? vec3(0.75, 0.08, 0.05) : line;
}`,
});

/**
 * Adds a highlight where the shading sets `worn`, and thins toward the top. Uses the same names as `rime`, to test that
 * they do not clash.
 */
const film = layer({
  name: "film",
  values: { much: "float" },
  facts: { worn: "float" },
  surface: `
const float TIGHT = 60.0;
void surface(inout Surface s, Light l) { s.opacity *= 1.0 - 0.6 * smoothstep(0.2, 0.9, s.rest.z); }`,
  shade: `
vec3 shade(Surface s, Light l, vec3 under) {
  return under + l.key_colour * material.much * facts.worn * pow(max(dot(s.normal, normalize(l.key + s.toward)), 0.0), TIGHT);
}`,
});

const rime = layer({
  name: "rime",
  values: { much: "float" },
  scene: { from: "float" },
  shade: `
const float TIGHT = 0.15;
vec3 shade(Surface s, Light l, vec3 under) {
  return mix(under, vec3(0.8, 0.9, 1.0), material.much * smoothstep(scene.from, scene.from + TIGHT, dot(s.normal, l.up)));
}`,
});

export const SCENES: Readonly<Record<string, Scene>> = {
  "silhouette and contact": (viewer, size) => {
    const relief = shading({
      name: "relief",
      shade: `
vec3 shade(Surface s, Light l) {
  float rim = silhouette(s.normal, 6.0);
  float blocked = contact_shadow(l.key, 28.0);
  return vec3(rim, blocked, 0.12 + 0.22 * max(dot(s.normal, l.key), 0.0));
}`,
    });
    viewer.shading(relief);
    viewer.mesh("knot", knot(2, 3, 0.32));
    return { ...seen(viewer, size, ["knot"]), draws: [{ mesh: "knot", material: relief.material({}) }] };
  },

  "foreground detail": (viewer, size) => {
    const cover = shading({
      name: "cover",
      surface: "void surface(inout Surface s, Light l) { s.opacity *= 1.0 - 0.8 * detail_behind(18.0); }",
      shade: "vec3 shade(Surface s, Light l) { return s.colour * (0.25 + 0.75 * abs(s.normal.z)); }",
    });
    const under = shading({
      name: "under",
      shade: "vec3 shade(Surface s, Light l) { return s.colour * (1.0 - 0.7 * foreground_at(vec2(8, 8))); }",
    });
    viewer.shading(cover);
    viewer.shading(under);
    viewer.mesh("knot", knot(2, 3, 0.23));
    viewer.mesh("card", square(3.4, [0, -1.1, 0], true));
    return {
      ...facing(viewer.box("knot", "card")!, size),
      draws: [
        { mesh: "card", material: under.material({ screen: "detail", colour: paper }) },
        { mesh: "knot", material: cover.material({ screen: "foreground", colour: teal }) },
      ],
      outline: { ...line, perspective: true, inside: false },
    };
  },

  "soft lines": (viewer, size) => {
    viewer.mesh("knot", knot(2, 3, 0.32));
    return {
      ...seen(viewer, size, ["knot"]),
      draws: [{ mesh: "knot", material: plain.material({ colour: paper }) }],
      outline: { ...line, inside: "soft" },
    };
  },

  "three looks": (viewer, size) => {
    viewer.shading(toon);
    viewer.shading(velvet);
    viewer.mesh("knot", knot(2, 3, 0.26));
    viewer.mesh("floor", square(12, [0, 0, -1.8]));
    const draws: Draw[] = [
      { mesh: "floor", material: plain.material({ colour: paper }), outline: false },
      { mesh: "knot", place: placed([3.7, 0, 0], 0.2), material: plain.material({ colour: red, values: { gloss: 0.85 } }) },
      { mesh: "knot", place: placed([0, 0, 0]), material: toon.material({ colour: css("#f2b84b"), values: { deep: css("#8c3b2a"), steps: 2 } }) },
      { mesh: "knot", place: placed([-3.7, 0, 0], -0.2), material: velvet.material({ colour: teal }), outline: false },
    ];
    const box: Box = { min: [-5.4, -0.8, -1.8], max: [5.4, 0.8, 1.7] };
    return {
      ...facing(box, size, 0.12),
      draws,
      scene: { toon: toon.lit({ edge: 0.04 }) },
      outline: line,
    };
  },

  "layers and their lines": (viewer, size) => {
    const [filmed, both, filmedPlain] = [layered(wool, film), layered(wool, film, rime), layered(plain, film)];
    for (const one of [wool, filmed, both, filmedPlain]) viewer.shading(one);
    viewer.texture("areas", { format: "rgba8", width: 64, height: 64, srgb: false, data: texels(64, 64, (x) => [x % 16 < 8 ? 255 : 0, 0, 0, 255]) });
    [-3.3, -1.1, 1.1, 3.3].forEach((x, at) => viewer.mesh(`ball${at}`, sphere(0.95, [x, 0, 0], 40)));
    const [own, much] = [{ colour: css("#d8a657"), textures: { areas: "areas" } }, { values: { much: 0.9 } }];
    return {
      ...seen(viewer, size, ["ball0", "ball3"], 0, 0.1),
      draws: [
        { mesh: "ball3", material: filmedPlain.material({ colour: teal }) },
        { mesh: "ball2", material: wool.material(own) },
        { mesh: "ball1", material: filmed.material(own, { film: much }) },
        { mesh: "ball0", material: both.material(own, { film: much, rime: much }) },
      ],
      scene: { rime: rime.lit({ from: 0.35 }) },
      outline: { ...line, width: 4 },
    };
  },

  "coverage": (viewer, size) => {
    viewer.texture("leaf", { format: "rgba8", width: 64, height: 64, srgb: true, data: texels(64, 64, (x, y) => [80, 170, 90, Math.hypot(x - 31.5, y - 31.5) % 16 < 8 ? 255 : 0]) });
    viewer.texture("fade", { format: "rgba8", width: 64, height: 64, srgb: true, data: texels(64, 64, (_, y) => [220, 90, 70, y * 4]) });
    viewer.texture("half", { format: "rgba8", width: 64, height: 64, srgb: false, keep: { channel: 2, from: 1 }, data: texels(64, 64, (x, y) => [0, 0, x + y > 63 ? 255 : 200, 0]) });
    viewer.mesh("wall", square(8, [0, -1.2, 0], true));
    [-2.1, -0.7, 0.7, 2.1].forEach((x, at) => viewer.mesh(`card${at}`, square(1.2, [x, 0, 0], true)));
    return {
      ...seen(viewer, size, ["card0", "card3"], 0.3),
      draws: [
        { mesh: "wall", material: plain.material({ colour: paper }), outline: false },
        { mesh: "card0", material: plain.material({ base: "leaf", coverage: "cutout" }) },
        { mesh: "card1", material: plain.material({ base: "fade", coverage: "blend" }) },
        { mesh: "card2", material: plain.material({ base: "leaf", cut: "half" }) },
        { mesh: "card3", material: plain.material({ colour: teal, opacity: 0.4 }), shadow: false },
      ],
      outline: line,
    };
  },

  "spaces and normal maps": (viewer, size) => {
    const bump = texels(64, 64, (x, y) => {
      const [dx, dy] = [((x % 32) - 15.5) / 12, ((y % 32) - 15.5) / 12];
      return Math.hypot(dx, dy) < 1 ? [128 + dx * 90, 128 + dy * 90, 255, 255] : [128, 128, 255, 255];
    });
    viewer.texture("bump", { format: "rgba8", width: 64, height: 64, srgb: false, data: bump, wrap: "repeat" });
    const wide = (mesh: Mesh): Mesh => ({ ...mesh, uvs: mesh.uvs?.map((n) => n * 2) });
    const card = wide(square(1.6, [0, 0, 0], true));
    // The same card in the spaces other tools use. Each must look like the first.
    const kept = (to: (x: number, y: number, z: number) => [number, number, number], space: Mesh["space"], hand: number): Mesh => {
      const turned = (from: ArrayLike<number>, each: number) => Array.from({ length: from.length / each }, (_, v) => to(from[v * each], from[v * each + 1], from[v * each + 2]));
      return {
        ...card, space,
        positions: new Float32Array(turned(card.positions, 3).flat()),
        normals: new Int8Array(turned(card.normals!, 4).flatMap((n) => [...n, 0])),
        tangents: new Int8Array(turned(card.tangents!, 4).flatMap((t) => [...t, hand])),
      };
    };
    viewer.mesh("own", card);
    viewer.mesh("gltf", kept((x, y, z) => [-x, z, y], GLTF, 127));
    viewer.mesh("left", kept((x, y, z) => [-x, y, z], { up: "+z", facing: "+y", hand: "left", winding: "cw" }, -127));
    viewer.mesh("bare", { ...card, tangents: undefined });
    viewer.mesh("flat", { ...sphere(0.8, [0, 0, 0], 6), normals: undefined, tangents: undefined });
    const material = plain.material({ colour: red, textures: { normal: "bump" }, values: { gloss: 0.5 } });
    const box: Box = { min: [-4.4, -0.8, -0.8], max: [4.4, 0.8, 0.8] };
    return {
      ...facing(box, size),
      draws: [
        { mesh: "own", place: placed([3.6, 0, 0]), material },
        { mesh: "gltf", place: placed([-1.8, 0, 0]), material },
        { mesh: "left", place: placed([0, 0, 0]), material },
        { mesh: "bare", place: placed([-1.8, 0, 0]), material },
        { mesh: "flat", place: placed([-3.6, 0, 0]), material: plain.material({ colour: teal }) },
      ],
    };
  },

  "posed and reshaped": (viewer, size) => {
    const column = (x: number): Mesh => {
      const mesh = sphere(0.45, [0, 0, 0]);
      const positions = mesh.positions.map((n, i) => (i % 3 === 2 ? n * 3 : i % 3 === 0 ? n + x : n));
      const joints = new Uint16Array((positions.length / 3) * 8);
      const weights = new Uint8Array(joints.length);
      for (let v = 0; v < positions.length / 3; v++) {
        const up = Math.round(Math.min(Math.max(positions[v * 3 + 2] / 1.4 + 0.5, 0), 1) * 255);
        joints.set([0, 1], v * 8);
        weights.set([255 - up, up], v * 8);
      }
      return { ...mesh, positions, skin: { joints, weights } };
    };
    const names = ["rest", "bent", "wide"];
    names.forEach((name, at) => viewer.mesh(name, column(1.6 - at * 1.6)));
    const { positions } = column(-1.6);
    const middle = Uint32Array.from({ length: positions.length / 3 }, (_, v) => v).filter((v) => Math.abs(positions[v * 3 + 2]) < 0.5);
    viewer.keys("wide", [{ name: "belt", vertices: middle, deltas: new Float32Array([...middle].flatMap((v) => [(positions[v * 3] + 1.6) * 0.9, positions[v * 3 + 1] * 0.9, 0])) }]);
    const lean = 0.7;
    const poses = { bent: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, Math.cos(lean), 0, Math.sin(lean), 0, 0, 1, 0, 0, -Math.sin(lean), 0, Math.cos(lean), 0]) };
    return {
      ...seen(viewer, size, names, 0.2),
      draws: names.map((mesh, at) => ({ mesh, material: plain.material({ colour: [red, teal, paper][at] }) })),
      poses,
      morphs: { wide: new Map([["belt", 0.8]]) },
      outline: line,
    };
  },

  "finished": (viewer, size) => {
    viewer.mesh("ball", sphere(1));
    const box: Box = { min: [-1.4, -1, -1.7], max: [1.4, 1, 1.2] };
    return {
      ...facing(box, size),
      draws: [{ mesh: "ball", material: plain.material({ colour: [2.4, 0.9, 0.3], values: { gloss: 0.9 } }) }],
      finish: { bloom: { threshold: 0.8, strength: 0.7, halo: 2 }, floor: 0.35 },
    };
  },

  "overlays and highlight": (viewer, size) => {
    const mesh = sphere(1);
    viewer.mesh("ball", mesh);
    const values = Float32Array.from({ length: mesh.positions.length / 3 }, (_, v) => mesh.positions[v * 3 + 2]);
    const half = mesh.indices.length / 2;
    return {
      ...seen(viewer, size, ["ball"], 0.5),
      draws: [
        { mesh: "ball", first: 0, count: half, material: plain.material({ colour: paper }), tint: { colour: teal, share: 0.6 } },
        { mesh: "ball", first: half, material: plain.material({ colour: paper }) },
      ],
      over: [
        { kind: "heat", mesh: "ball", values, from: { at: 0.35, colour: [1, 0.5, 0.06, 0.5] }, to: { at: 1, colour: [0.9, 0.05, 0.1, 0.95] } },
        {
          kind: "lines", mesh: "ball",
          ends: new Float32Array([0, 0, -1.3, 0, 0, 1.3, -1.3, 0, 0, 1.3, 0, 0]), colours: new Uint8Array([255, 255, 255, 255, 40, 40, 60, 200]), widths: new Float32Array([4, 3]), dashed: new Uint8Array([0, 1]),
          dots: { at: new Float32Array([0, 0, 1.3, 1.3, 0, 0]), colours: new Uint8Array([216, 72, 63, 255, 47, 143, 139, 255]), sizes: new Float32Array([14, 14]), hollow: new Uint8Array([0, 1]) },
        },
      ],
    };
  },

  "unlit": (viewer, size) => {
    viewer.texture("rings", { format: "rgba8", width: 128, height: 64, drawn: [64, 32], srgb: true, data: texels(128, 64, (x, y) => ((x >> 3) + (y >> 3)) % 2 ? [216, 72, 63, 255] : [233, 226, 212, 255]) });
    viewer.mesh("ball", sphere(1));
    return { ...seen(viewer, size, ["ball"]), draws: [{ mesh: "ball", material: plain.material({ base: "rings" }) }], show: "unlit", outline: line };
  },

  "one channel": (viewer, size) => {
    viewer.texture("ramp", { format: "rgba8", width: 256, height: 1, srgb: false, data: texels(256, 1, (x) => [0, x, 0, 255]) });
    viewer.mesh("card", square(2, [0, 0, 0], true));
    viewer.mesh("none", square(2, [-2.2, 0, 0], true));
    const material = plain.material();
    return { ...seen(viewer, size, ["card", "none"], 0, 0), draws: [{ mesh: "card", material, shown: "ramp" }, { mesh: "none", material }], show: { channel: 1 } };
  },
};
