import { orbit, plain, shading, STUDIO, type Texture } from "../../src/index.ts";
import { portrait } from "../../src/examples/portrait.ts";
import type { Scene } from "./scenes.ts";

const satin = shading({
  name: "satin",
  shade: `
vec3 shade(Surface s, Light l) {
  float diffuse = dot(s.normal, l.key);
  float day = smoothstep(-0.15, 0.1, diffuse) * mix(0.7, 1.0, reaches(diffuse));
  float blocked = contact_shadow(l.key, 14.0);
  vec3 colour = s.colour * mix(vec3(0.42, 0.38, 0.6), vec3(1.38, 1.4, 1.6), day);
  float rim = silhouette(s.normal, 5.0) * max(dot(s.normal.xy, l.back.xy), 0.0);
  return colour * (1.0 - 0.45 * blocked) + vec3(0.58, 0.9, 1.0) * rim;
}`,
});

/** The README portrait in two materials, with a fine ink contour. */
export const hero: Scene = (viewer, size) => {
  viewer.shading(satin);
  const sheets = new Map<Texture, string>();
  const draws = portrait().map(({ kind, mesh, colour, paint }, i) => {
    const name = "part" + i;
    viewer.mesh(name, mesh);
    if (paint && !sheets.has(paint)) {
      viewer.texture(name, paint);
      sheets.set(paint, name);
    }
    const base = paint && sheets.get(paint);
    const polished = kind === "gem" || kind === "trim";
    const material = polished ? plain.material({ colour, values: { gloss: 0.8 } }) : satin.material({ colour, base });
    return { mesh: name, material, outline: polished ? false as const : undefined };
  });
  const box = viewer.box(...draws.map(draw => draw.mesh))!;
  const camera = orbit.camera({
    ...orbit.frame(box, size), target: [0, 0, -0.22], azimuth: orbit.FRONT - 0.21, elevation: 0.035, away: 4.12,
  }, size.width / size.height, box);
  return {
    draws, camera, light: STUDIO, outline: { width: 1.05, colour: [0.045, 0.026, 0.093], inside: "soft" },
    finish: { bloom: { threshold: 1.04, strength: 0.46, halo: 1.1 } },
  };
};
