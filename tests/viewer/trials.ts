import { css, layer, layered, orbit, plain, shading, STUDIO, toLinear, type Frame } from "../../src/index.ts";
import { knot, placed, sphere, texels } from "../shapes.ts";
import { both, counted, flat, framed, middle, opened, pause, SIZE, tooWide, WHOLE, why } from "./staged.ts";

export async function picks() {
  const viewer = opened();
  await viewer.ready();
  viewer.draw(framed(both()));
  const at = (point: readonly [number, number, number]) => viewer.project("left", point)!;
  const [left, right, none] = [at([1, 0, 0]), at([-1, 0, 0]), [2, 2] as const];
  const answers = await Promise.all([left, right, none].map(([x, y]) => viewer.pick(x, y)));
  const { from, along } = viewer.ray("left", ...left)!;
  const near = (1 - from[0]) * along[0] + (0 - from[1]) * along[1] + (0 - from[2]) * along[2];
  const off = Math.hypot(...from.map((n, axis) => n + along[axis] * near - [1, 0, 0][axis]));
  return { answers, sides: left[0] < right[0], off, box: viewer.box("left", { mesh: "right", place: placed([0, 0, 5]) }), none: viewer.box("nobody") };
}

/** Count depth and occlusion passes as the shading changes. */
export async function depthOnly() {
  const edge = flat("edge", "vec3(silhouette(s.normal, 3.0))");
  const shade = flat("shade", "vec3(closed())");
  const viewer = opened([edge, shade]);
  try {
    await viewer.ready();
    const depth = framed(both(edge.material()));
    const occlusion = framed(both(shade.material()));
    const draw = (frame: typeof depth) => counted(viewer, () => viewer.draw(frame));
    return { first: draw(depth), added: draw(occlusion), again: draw(depth), cached: draw(occlusion) };
  } finally {
    viewer.dispose();
  }
}

/** Compare depth reads with and without a shadow caster and with both paths to the occlusion unit. */
export async function screenReads() {
  const direct = flat("direct", "vec3(silhouette(s.normal, 6.0), contact_shadow(l.key, 28.0), 0.0)");
  const alias = shading({ name: "alias", shade: `
#define EDGE silhouette
#define SHADE contact_shadow
vec3 shade(Surface s, Light l) {
  return vec3(EDGE(s.normal, 6.0), SHADE(l.key, 28.0), 0.0);
}` });
  const rim = flat("rim", "vec3(silhouette /* span */ (s.normal, 6.0), 0.0, 0.0)");
  const viewer = opened([direct, alias, rim]);
  const mesh = knot(2, 3, 0.32);
  const half = mesh.indices!.length / 2;
  viewer.mesh("knot", mesh);
  try {
    await viewer.ready();
    const read = async (look: typeof direct, shadow: boolean | "mixed", ink = false) => {
      const outline = ink ? { colour: [0, 0, 0] as const, width: 1 } : undefined;
      const draw = { mesh: "knot", material: look.material() };
      const draws = shadow === "mixed" ? [{ ...draw, count: half }, { ...draw, first: half, shadow: false }] : [{ ...draw, shadow }];
      viewer.draw(framed(draws, { outline, finish: { tone: false } }));
      const { data } = (await viewer.capture())!;
      return [0, 1].map(channel => data.reduce((sum, value, i) => sum + (i % 4 === channel ? value : 0), 0));
    };
    return {
      alias: await read(alias, true), caster: await read(direct, true), ghost: await read(direct, false),
      rim: await read(rim, false), rimCaster: await read(rim, true), mixed: await read(direct, "mixed"),
      mixedInk: await read(direct, "mixed", true), ink: await read(direct, false, true), casterAgain: await read(direct, true, true),
    };
  } finally {
    viewer.dispose();
  }
}

/** Which work each kind of change causes. */
export async function work() {
  const bare = flat("bare", "s.colour");
  const viewer = opened([plain, bare]);
  await viewer.ready();
  const outline = { colour: css("#000"), width: 1 };
  const [camera, turned] = [0, 0.1].map((by) => orbit.camera(orbit.turn(orbit.frame(WHOLE, SIZE), by, 0), 1.25, WHOLE));
  const material = plain.material();
  viewer.keys("left", [{ name: "up", vertices: new Uint32Array([0, 1, 2]), deltas: new Float32Array(9).fill(0.1) }]);
  const draw = (more: Partial<Frame> = {}, draws = both(material)) => counted(viewer, () => {
    if (!viewer.draw(framed(draws, { camera, outline, ...more }))) throw new Error("nothing was drawn");
  });
  draw();
  return {
    same: draw(),
    lit: draw({}, both(material).map((one, at) => ({ ...one, tint: at === 0 ? { colour: css("#f00"), share: 0.5 } : undefined }))),
    relit: draw({ light: { ...STUDIO, key: { to: [0.2, 0.7, 0.3], colour: [1, 1, 1] } } }),
    turned: draw({ camera: turned }),
    reshaped: draw({ camera: turned, morphs: { left: new Map([["up", 1]]) } }),
    bare: draw({ camera: turned, outline: undefined }, both(bare.material())),
  };
}

export async function replaced() {
  const viewer = opened();
  const [red, green, broken] = [flat("look", "vec3(1.0, 0.0, 0.0)"), flat("look", "vec3(0.0, 1.0, 0.0)"), flat("look", "vec3(nothing)")];
  viewer.shading(red);
  const frame = framed(both(red.material()), { finish: { tone: false } });
  viewer.frames(() => frame);
  const first = await middle(viewer);
  viewer.shading(green);
  const kept = viewer.draw(frame);
  await viewer.ready(["look"]);
  const second = await middle(viewer);
  viewer.shading(broken);
  const why = await viewer.ready(["look"]).then(() => "it compiled", (error: Error) => `${error.name}: ${error.message}`);
  return { first, kept, second, why, after: await middle(viewer) };
}

/** A shading and a layer that use the same names, and a layer that does not compile. */
export async function joined() {
  const names = "#define tight 20.0\nconst float A = 1.0, B = tight / 40.0;\n";
  const look = shading({ name: "look", values: { much: "float" }, shade: `${names}vec3 shade(Surface s, Light l) { return vec3(material.much * A, 0.0, 0.0); }` });
  const alike = layer({ name: "alike", values: { much: "float" }, shade: "const float A = 0.0, B = 1.0;\nvec3 shade(Surface s, Light l, vec3 under) { float tight = B; return under + vec3(A, material.much * tight, 0.0); }" });
  const broken = layer({ name: "broken", shade: "\nvec3 shade(Surface s, Light l, vec3 under) { return vec3(nothing); }" });
  const [good, bad] = [layered(look, alike), layered(look, broken)];
  const viewer = opened([look, good, bad]);
  await viewer.ready(["look+alike"]);
  viewer.draw(framed(both(good.material({ values: { much: 1 } }, { alike: { values: { much: 1 } } })), { finish: { tone: false } }));
  return { drawn: await middle(viewer), why: await viewer.ready(["look+broken"]).then(() => "it compiled", (error: Error) => error.message) };
}

export async function until() {
  const viewer = opened([]);
  const [quick, slow] = [flat("quick", "vec3(0.0, 0.0, 1.0)"), shading({ name: "slow", until: "quick", values: { much: "vec3" }, shade: "vec3 shade(Surface s, Light l) { return material.much; }" })];
  viewer.shading(quick);
  await viewer.ready();
  viewer.shading(slow);
  const frame = framed(both(slow.material({ values: { much: [1, 1, 0] } })), { finish: { tone: false } });
  const drawn = viewer.draw(frame);
  await viewer.ready();
  await new Promise<void>((then) => viewer.drawn(then));
  return { drawn, then: await middle(viewer) };
}

export async function veiled() {
  const viewer = opened();
  await viewer.ready();
  viewer.draw(framed(both(plain.material({ opacity: 0.5 })), { show: "unlit" }));
  return middle(viewer);
}

export async function refused() {
  const viewer = opened();
  await viewer.ready();
  return {
    unknown: why(() => viewer.draw(framed([{ mesh: "left", material: { shading: "nobody" } }]))),
    value: why(() => viewer.draw(framed([{ mesh: "left", material: { shading: "plain", values: { shine: 1 } } }]))),
    uneven: why(() => viewer.mesh("bad", { ...sphere(1, [0, 0, 0], 4), uvs: new Float32Array(3) })),
    ragged: why(() => viewer.mesh("bad", { ...sphere(1, [0, 0, 0], 4), positions: new Float32Array(4) })),
    index: why(() => viewer.mesh("bad", { ...sphere(1, [0, 0, 0], 4), indices: new Uint16Array([0, 1, 45]) })),
    box: why(() => viewer.mesh("bad", { ...sphere(1, [0, 0, 0], 4), box: { min: [NaN, 0, 0], max: [1, 1, 1] } })),
    place: why(() => viewer.draw(framed([{ mesh: "left", material: plain.material(), place: new Float32Array(16).fill(NaN) }]))),
    lines: why(() => viewer.draw(framed(both(), { over: [{ kind: "lines", mesh: "left", ends: new Float32Array(6), colours: new Uint8Array(8), widths: new Float32Array(2) }] }))),
    shrunk: why(() => viewer.texture("bad", { format: "rgba8", width: 4, height: 4, drawn: [3, 2], srgb: true, data: new Uint8Array(64) })),
    texture: why(() => viewer.texture("bad", { format: "rgba8", width: 4, height: 4, srgb: true, data: new Uint8Array(8) })),
    outside: why(() => {
      viewer.texture("dot", { format: "rgba8", width: 2, height: 2, srgb: true, data: texels(2, 2, () => [0, 0, 0, 255]) });
      viewer.texels("dot", { x: 1, y: 0, width: 2, height: 1 }, new Uint8Array(8));
    }),
    narrow: why(() => viewer.texture("bad", { format: "bc7", width: 6, height: 4, srgb: true, data: new Uint8Array(32) })),
    levels: why(() => viewer.texture("bad", { format: "rgba8", width: 4, height: 4, levels: 9, srgb: true, data: new Uint8Array(999) })),
    key: why(() => viewer.keys("left", [{ name: "far", vertices: new Uint32Array([9999]), deltas: new Float32Array(3) }])),
    wide: why(() => viewer.shading(tooWide("wide"))),
    absent: why(() => viewer.draw(framed([{ mesh: "nobody", material: plain.material() }]))),
  };
}

export async function lost() {
  const viewer = opened();
  const frame = framed(both(plain.material({ colour: css("#fff") })));
  viewer.frames(() => frame);
  const before = await middle(viewer);
  const back = new Promise<void>((then) => viewer.restored(then));
  const context = viewer.canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
  context.loseContext();
  await pause(50);
  viewer.mesh("left", sphere(0.5));
  const during = viewer.draw(frame);
  context.restoreContext();
  await back;
  viewer.mesh("left", sphere(0.8, [1, 0, 0], 16));
  return { before, during, after: await middle(viewer) };
}

export async function resized() {
  const viewer = opened();
  viewer.frames(({ aspect }) => framed(both(), { camera: orbit.camera(orbit.frame(WHOLE, SIZE), aspect, WHOLE) }));
  await viewer.capture();
  const before = [viewer.canvas.width, viewer.canvas.height];
  const next = new Promise<void>((then) => viewer.drawn(then));
  viewer.canvas.style.width = "300px";
  await next;
  const after = [viewer.canvas.width, viewer.canvas.height];
  viewer.frames(() => null);
  const again = new Promise<boolean>((then) => {
    viewer.drawn(() => then(true));
    setTimeout(() => then(false), 5000);
  });
  viewer.canvas.style.width = "200px";
  return { before, after, unchanged: await again };
}

export async function exposure() {
  const grey = flat("grey", "vec3(0.125)");
  const viewer = opened([grey]);
  try {
    await viewer.ready();
    const draws = both(grey.material({ colour: [0.25, 0.25, 0.25] }));
    const draw = (finish: Frame["finish"], show?: Frame["show"]) => viewer.draw(framed(draws, { finish, show }));
    const pixel = (finish: Frame["finish"], show?: Frame["show"]) => {
      draw(finish, show);
      return middle(viewer);
    };
    const up = { tone: false, exposure: 1 };
    const glow = { ...up, bloom: { threshold: 0.2, strength: 1, halo: 0 } };
    const green = { tone: false, balance: [1, 2, 1] as const };
    const grade = { ...up, balance: [2, 0.5, 0] as const };
    return {
      base: await pixel({ tone: false }), up: await pixel(up), grade: await pixel(grade),
      green: await pixel(green), greenBloom: await pixel({ ...green, bloom: glow.bloom }),
      shown: await pixel(grade, { channel: null }), texture: await pixel({}, { channel: null }),
      bloom: await pixel(glow), below: await pixel({ ...glow, exposure: 0 }),
      unlit: await pixel(grade, "unlit"), source: await pixel({}, "unlit"),
      missing: why(() => draw({ balance: null } as unknown as Frame["finish"])),
      invalid: why(() => draw({ exposure: Infinity })), negative: why(() => draw({ balance: [1, -1, 1] })),
      restored: await pixel({ tone: false }),
    };
  } finally {
    viewer.dispose();
  }
}

export async function filmic() {
  const panel = flat("panel", "s.colour");
  const viewer = opened([panel]);
  try {
    await viewer.ready();
    const read = (colour: readonly [number, number, number], tone: true | "filmic") => {
      viewer.draw(framed(both(panel.material({ colour })), { finish: { tone } }));
      return middle(viewer);
    };
    const steps = [];
    for (const value of [0, 0.01, 0.18, 1, 2, 4, 8, 16]) {
      steps.push((await read([value, value, value], "filmic"))[0]);
    }
    const warm = [8, 4, 2] as const;
    return { steps, warm: await read(warm, "filmic"), standard: await read(warm, true) };
  } finally {
    viewer.dispose();
  }
}

export async function softBloom() {
  const panel = flat("panel", "s.colour");
  const viewer = opened([panel]);
  try {
    await viewer.ready();
    const draw = (value: number, finish: Frame["finish"]) => {
      const material = panel.material({ colour: [value, value, value] });
      viewer.draw(framed(both(material), { finish }));
    };
    const read = async (value: number, finish: Frame["finish"]) => {
      draw(value, finish);
      return (await middle(viewer))[0];
    };
    const bloom = { threshold: 0.5, strength: 2, halo: 0 };
    const soft = { tone: false, bloom: { ...bloom, knee: 0.25 } };
    const hard = { tone: false, bloom };
    return {
      low: await read(0.125, soft), base: await read(0.125, hard),
      edge: await read(0.5, soft), cutoff: await read(0.5, hard),
      disabled: await read(0.5, { tone: false, bloom: { ...bloom, knee: 0 } }),
      invalid: why(() => draw(0.5, { bloom: { ...bloom, knee: 0.6 } })),
    };
  } finally {
    viewer.dispose();
  }
}

export async function narrowBloom() {
  const stripes = flat("stripes", "vec3(mod(floor(gl_FragCoord.x), 8.0) < 1.0 ? 8.0 : 0.0)");
  const viewer = opened([stripes]);
  try {
    await viewer.ready();
    const draws = both(stripes.material());
    const read = async (knee: number) => {
      viewer.draw(framed(draws, { finish: { bloom: { threshold: 1, knee, strength: 1, halo: 0 } } }));
      return (await middle(viewer))[0];
    };
    return { hard: await read(0), soft: await read(0.25), restored: await read(0) };
  } finally {
    viewer.dispose();
  }
}

export async function movingShadows() {
  const look = flat("moving", "vec3(contact_shadow(l.key, 28.0), reaches(dot(s.normal, l.key)), 0.0)");
  const viewer = opened([look]);
  viewer.mesh("knot", knot(2, 3, 0.32));
  try {
    await viewer.ready();
    const read = async (x: number) => {
      const light = { ...STUDIO, key: { ...STUDIO.key, to: [x, 0.7, 0.42] as const } };
      viewer.draw(framed([{ mesh: "knot", material: look.material() }], { light, finish: { tone: false } }));
      return (await viewer.capture())!.data;
    };
    const a = await read(0.35);
    const nearby = await read(0.3501);
    const across = await read(-0.35);
    const again = await read(0.35);
    return [0, 1].map((channel) => {
      const peak = (b: typeof a) => {
        let difference = 0;
        for (let i = channel; i < a.length; i += 4) difference = Math.max(difference, Math.abs(a[i] - b[i]));
        return difference;
      };
      return {
        filtered: a.some((v, i) => i % 4 === channel && v > 0 && v < 255),
        step: peak(nearby), moved: peak(across), replay: peak(again),
      };
    });
  } finally {
    viewer.dispose();
  }
}

export async function screenLayers() {
  const see = flat("see", "detail_behind(0.0) > 0.5 ? vec3(0,1,detail_behind(4.0)) : vec3(1,0,0)");
  const depth = flat("depth", "vec3(foreground_at(vec2(0)))");
  const viewer = opened([see, depth]);
  try {
    await viewer.ready();
    const front = { mesh: "left", place: placed([0, 0.35, 0]), material: see.material({ screen: "foreground" }) };
    const back = { mesh: "left", material: see.material({ screen: "detail" }) };
    const block = { mesh: "left", place: placed([0, 0.17, 0]), material: see.material() };
    const draw = async (draws: Frame["draws"]) => {
      const counts = counted(viewer, () => viewer.draw(framed(draws, { finish: { tone: false } })));
      return { pixel: await middle(viewer), count: counts.drawElements };
    };
    const base = await draw([front, back].map(item => ({ ...item, material: depth.material({ screen: item.material.screen }) })));
    const added = await draw([front, back]);
    const again = await draw([front, back]);
    const swapped = await draw([back, front]);
    const blocked = await draw([front, block, back]);
    const quiet = await draw([{ ...front, shadow: false }, back]);
    const closer = await draw([front, { ...back, place: placed([0, 0.6, 0]) }]);
    const away = await draw([{ ...front, mesh: "right" }, back]);
    const changed = await draw([front, { ...back, material: see.material() }]);
    return { base, added, again, swapped, blocked, quiet, closer, away, changed };
  } finally {
    viewer.dispose();
  }
}

export async function movingLines() {
  const paper = flat("paper", "vec3(1.0)");
  const viewer = opened([paper]);
  viewer.mesh("knot", knot(2, 3, 0.32));
  try {
    await viewer.ready();
    const read = async (x: number) => {
      viewer.draw(framed([{ mesh: "knot", material: paper.material(), outline: false, place: placed([x, 0, 0]) }], {
        outline: { width: 1, colour: [0, 0, 0], inside: "soft", perspective: true }, finish: { tone: false },
      }));
      return (await viewer.capture())!.data;
    };
    const first = await read(0);
    const step = await read(0.004);
    const replay = await read(0);
    let peak = 0, changes = 0;
    for (let i = 0; i < first.length; i += 4) {
      // Compare fully covered pixels without an outer shell.
      if (first[i + 3] !== 255 || step[i + 3] !== 255) continue;
      const gap = Math.abs(first[i] - step[i]);
      peak = Math.max(peak, gap);
      if (gap > 4) changes++;
    }
    return { peak, changes, replay: first.every((v, i) => replay[i] === v) };
  } finally {
    viewer.dispose();
  }
}

export async function edgeFilter() {
  const pattern = flat("pattern", "vec3(float(white && p.y != p.x + 22.0))", `
    vec2 p = floor(gl_FragCoord.xy) - vec2(50.0, 80.0);
    bool white = dot(p, p) < 0.1 || p.x == 9.0 || p.y > 12.0 + p.x * 0.5;
  `);
  const viewer = opened([pattern]);
  try {
    await viewer.ready();
    const read = async (smoothEdges: boolean, show?: Frame["show"]) => {
      viewer.draw(framed(both(pattern.material()), { finish: { tone: false, smoothEdges }, show }));
      return (await viewer.capture())!.data;
    };
    const first = await read(false), filtered = await read(true);
    const hotspot = async (exposure: number) => {
      viewer.draw(framed(both(pattern.material()), { finish: { exposure, smoothEdges: true } }));
      return (await viewer.capture())!.data;
    };
    const bright = await hotspot(2), brighter = await hotspot(7);
    const plain = await read(false, "unlit"), inspect = await read(true, "unlit");
    const at = (x: number, y = 80) => 4 * ((SIZE.height - 1 - y) * SIZE.width + x);
    const dot = at(50);
    let softened = 0;
    for (let i = 0; i < first.length; i += 4) {
      if (first[i + 3] === 255 && first[i] !== filtered[i]) softened++;
    }
    return {
      bounded: bright[dot] === brighter[dot] && bright[dot] < 225,
      peak: first[dot], reduced: filtered[dot], line: filtered[at(59)], softened,
      diagonal: filtered[at(50, 102)], beside: filtered[at(52, 102)],
      coverage: first.every((value, i) => i % 4 !== 3 || filtered[i] === value),
      inspection: plain.every((value, i) => inspect[i] === value),
    };
  } finally {
    viewer.dispose();
  }
}

export async function coveredDetail() {
  const see = flat("exposure", "vec3(detail_behind(0.0), detail_behind(18.0), 0.0)");
  const viewer = opened([see]);
  viewer.mesh("detail", sphere(0.86));
  viewer.mesh("strip", sphere(0.8));
  try {
    await viewer.ready();
    const place = placed([0, 0.38, 0]);
    place[0] = 0.25;
    const draws: Frame["draws"] = [
      { mesh: "detail", material: see.material({ screen: "detail" }) },
      { mesh: "strip", material: see.material({ screen: "foreground" }), place },
    ];
    viewer.draw(framed(draws, { finish: { tone: false } }));
    const { data, width, height } = (await viewer.capture())!;
    const start = width * (height / 2);
    let difference = 0, partial = 0;
    for (let x = 0; x < width / 2; x++) {
      const left = 4 * (start + x), right = 4 * (start + width - 1 - x);
      if (data[left] !== 255 || data[right] !== 255) continue;
      if (data[left + 1] > 0 && data[left + 1] < 255) partial++;
      difference = Math.max(difference, Math.abs(data[left + 1] - data[right + 1]));
    }
    // Leave only a two-pixel opening on each side, between the first and last rings.
    const narrow = placed([0, 0, 0]), cover = placed([0, 0.38, 0]);
    narrow[0] = 0.20;
    cover[0] = 0.13;
    viewer.draw(framed([{ ...draws[0], place: narrow }, { ...draws[1], place: cover }], { finish: { tone: false } }));
    const gap = (await viewer.capture())!.data[4 * (start + width / 2) + 1];
    return { difference, partial, gap };
  } finally {
    viewer.dispose();
  }
}

export async function fractionalCoverage() {
  const panel = flat("panel", "vec3(0.08)");
  const backing = flat("backing", "vec3(0.32)");
  const stripe = flat("stripe", "vec3(0.25 + 0.06 * float(int(gl_FragCoord.x) == 225))");
  const results = [];
  for (const scale of [1.25, 1.5, 1.75, 2]) {
    const viewer = opened([panel, backing, stripe], false, scale);
    try {
      await viewer.ready();
      for (const [opacity, behind] of [[0.39, 0], [0.87, 0], [0.39, 1], [0.39, 0.5]] as const) {
        const draws = both(panel.material({ opacity }));
        if (scale === 1.5) draws[1] = { mesh: "right", material: stripe.material() };
        if (behind) {
          draws.push({ mesh: "left", material: backing.material({ opacity: behind }), place: placed([0, -0.2, 0]) });
        }
        const read = async (smoothEdges: boolean) => {
          viewer.draw(framed(draws, { finish: { smoothEdges, tone: false } }));
          return (await viewer.capture())!;
        };
        const before = await read(false);
        const after = await read(true);
        const patch = (data: Uint8Array | Uint8ClampedArray) => {
          const values = [];
          for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
            const offset = (before.height / 2 + y - 8) * before.width + Math.floor(before.width / 4) + x - 8;
            // Capture returns straight sRGB. Compare the light over black
            // in linear space for stacked draws and alpha for a single draw.
            const alpha = data[offset * 4 + 3];
            values.push(behind ? 255 * toLinear(data[offset * 4] * alpha / (255 * 255)) : alpha);
          }
          const mean = values.reduce((a, b) => a + b) / values.length;
          return { span: Math.max(...values) - Math.min(...values), mean };
        };
        const shape = before.data.every((v, i) => i % 4 !== 3 || (v === 0) === (after.data[i] === 0));
        const line = 4 * (120 * 300 + 225);
        const intact = scale !== 1.5 || (before.data[line] > before.data[line + 4] && before.data[line] === after.data[line]);
        results.push({ scale, shape, intact, behind, raw: patch(before.data), smooth: patch(after.data) });
      }
    } finally {
      viewer.dispose();
    }
  }
  return results;
}
