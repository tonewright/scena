import type { Light } from "../contract/frame.ts";
import { shading } from "../contract/shading.ts";

/** A soft three-light studio: a warm key from the upper right, a cool fill, and a rim behind. */
export const STUDIO: Light = {
  key: { to: [0.55, 0.6, 0.6], colour: [1.05, 1, 0.94] },
  fill: { to: [-0.7, 0.1, 0.5], colour: [0.2, 0.24, 0.32] },
  back: { to: [-0.4, 0.45, -0.8], colour: [0.9, 0.85, 0.8] },
  sky: [0.34, 0.37, 0.43],
  ground: [0.13, 0.115, 0.1],
};

/**
 * Colour, a normal map and a highlight, by the frame's light alone. `gloss` runs from 0, dull, to 1, wet; `normal` is
 * a tangent-space normal map as glTF keeps it, its red and green the two sides.
 */
export const plain = shading({
  name: "plain",
  textures: ["normal"],
  values: { gloss: "float" },
  shade: `
vec3 shade(Surface s, Light l) {
  vec3 n = s.normal;
  if (has_normal) {
    vec3 way = texture(normal, s.uv).xyz * 2.0 - 1.0;
    n = mapped(s, vec3(way.xy, sqrt(max(1.0 - dot(way.xy, way.xy), 0.0))));
  }
  float day = max(dot(n, l.key), 0.0);
  float key = day * reaches(day);
  vec3 lit = l.key_colour * key + l.fill_colour * max(dot(n, l.fill), 0.0);
  lit += mix(l.ground, l.sky, dot(n, l.up) * 0.5 + 0.5) * (1.0 - closed());

  float edge = 1.0 - max(dot(n, s.toward), 0.0);
  vec3 rim = l.back_colour * pow(edge, 3.0) * max(dot(n, l.back) + 0.6, 0.0);
  float tight = exp2(3.0 + 7.0 * material.gloss);
  float shine = pow(max(dot(n, normalize(l.key + s.toward)), 0.0), tight) * mix(0.03, 1.4, material.gloss * material.gloss);
  return s.colour * (lit + rim * 0.5) + l.key_colour * shine * key;
}`,
});
