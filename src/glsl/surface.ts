import { covered } from "./coverage.ts";
import { SCREEN } from "./screen.ts";
import { TRANSFER } from "../colour/transfer.ts";
import { within, type Kinds, type Shading } from "../contract/shading.ts";
import { COVERAGE, HEAD, NORMAL, VIEW, WORN } from "./chunks.ts";
import { macrosOf, textWithin } from "./within.ts";

/** The words of a material's block before its shading's own values: colour and opacity. */
export const MATERIAL_HEAD = 4;

/** The types and functions a shading can use. */
const GIVEN = `
struct Surface {
  vec3 colour;
  float opacity;
  vec3 normal;
  vec3 facing;
  vec4 tangent;
  vec3 rest;
  vec3 eye;
  vec3 toward;
  vec2 uv;
  vec2 uv2;
  vec4 vertex_colour;
  bool front;
};

struct Light {
  vec3 key;
  vec3 key_colour;
  vec3 fill;
  vec3 fill_colour;
  vec3 back;
  vec3 back_colour;
  vec3 up;
  vec3 sky;
  vec3 ground;
};`;

const HELPERS = `
vec3 to_eye(vec3 point) {
  return (scena_eyes * vec4(point, 1.0)).xyz;
}

vec3 to_eye_direction(vec3 way) {
  return mat3(scena_eyes) * way;
}

float reaches(float ndl) {
  if (!scena_shadowed) return 1.0;
  vec4 lit = scena_to_shadow * vec4(scena_eye, 1.0);
  vec3 at = lit.xyz * 0.5 + 0.5;
  if (at.z > 1.0 || any(lessThan(at.xy, vec2(0.0))) || any(greaterThan(at.xy, vec2(1.0)))) return 1.0;
  // Shadow depth units. Increase the offset at grazing angles to suppress self-shadowing.
  float bias = 0.0015 + 0.006 * (1.0 - clamp(ndl, 0.0, 1.0));
  // Pair adjacent taps of a separable 1,2,3,4,3,2,1 filter in the hardware comparison sampler.
  vec2 size = vec2(textureSize(scena_shadow, 0));
  vec2 texel = at.xy * size - 0.5;
  vec2 f = fract(texel);
  vec2 base = floor(texel) + 0.5;
  vec2 weight[4] = vec2[4](3.0 - 2.0 * f, 7.0 - 2.0 * f, 5.0 + 2.0 * f, 1.0 + 2.0 * f);
  vec2 uv[4] = vec2[4]((base - 3.0 + (2.0 - f) / weight[0]) / size,
                       (base - 1.0 + (4.0 - f) / weight[1]) / size,
                       (base + 1.0 + (2.0 + f) / weight[2]) / size,
                       (base + 3.0 + f / weight[3]) / size);
  float sum = 0.0;
  for (int y = 0; y < 4; y++) {
    for (int x = 0; x < 4; x++) {
      float light = texture(scena_shadow, vec3(uv[x].x, uv[y].y, at.z - bias));
      sum += weight[x].x * weight[y].y * light;
    }
  }
  return sum / 256.0; // Each axis sums to 16.
}

float closed() {
  return !scena_occluded ? 0.0 : texture(scena_occlusion, gl_FragCoord.xy / scena_size.xy).r;
}

vec3 mapped(Surface s, vec3 way) {
  vec3 tangent = s.tangent.xyz - s.normal * dot(s.normal, s.tangent.xyz);
  if (dot(tangent, tangent) > 1e-10) {
    tangent = normalize(tangent);
    // The normal of a back face was flipped, so the handedness of its tangent frame flips too.
    float hand = (s.tangent.w < 0.0 ? -1.0 : 1.0) * (s.front ? 1.0 : -1.0);
    return normalize(tangent * way.x + cross(s.normal, tangent) * hand * way.y + s.normal * way.z);
  }
  vec3 across = dFdx(s.eye), along = dFdy(s.eye);
  vec2 u = dFdx(s.uv), v = dFdy(s.uv);
  vec3 a = cross(along, s.normal), b = cross(s.normal, across);
  vec3 t = a * u.x + b * v.x, d = a * u.y + b * v.y;
  float most = max(dot(t, t), dot(d, d));
  if (most <= 0.0) return s.normal;
  return normalize((t * way.x + d * way.y) * inversesqrt(most) + s.normal * way.z);
}`;

/** The start of both programs of a shading: the pixel after its `surface` and its layers'. */
const BEGIN = ({ surface, facts, layers }: Shading) => `
  vec4 base = (scena_worn & ${WORN.base}) != 0 ? texture(scena_base, scena_uv) : vec4(1.0);
  float covered = scena_kept(scena_uv);
  if ((scena_worn & ${WORN.cutout}) != 0) covered *= scena_sharp(base.a, scena_cutoff);
  if ((scena_worn & ${WORN.blend}) != 0) covered *= base.a;

  Surface s;
  s.colour = base.rgb * material.scena_fixed.rgb;
  s.opacity = material.scena_fixed.a;
  s.normal = scena_normal();
  s.facing = scena_facing;
  s.tangent = scena_tangent;
  s.rest = scena_rest;
  s.eye = scena_eye;
  s.toward = normalize(-scena_eye);
  s.uv = scena_uv;
  s.uv2 = scena_uv2;
  s.vertex_colour = scena_colour;
  s.front = gl_FrontFacing;
  Light l = Light(scena_key.xyz, scena_key_colour.rgb, scena_fill.xyz, scena_fill_colour.rgb, scena_back.xyz, scena_back_colour.rgb, scena_view[2].xyz, scena_sky.rgb, scena_ground.rgb);
${Object.entries(facts).map(([name, kind]) => `  facts.${name} = ${kind}(0);`).join("\n")}
  ${surface ? "surface(s, l);" : ""}
  vec3 alone = s.colour;
  ${layers.filter((one) => one.surface).map((one) => `${within(one, "surface")}(s, l);`).join("\n  ")}
  covered *= clamp(s.opacity, 0.0, 1.0);`;

const SURFACE = (shading: Shading) => `
uniform vec4 scena_tint;

vec3 scena_as_stored() {
  if ((scena_worn & ${WORN.shown}) == 0) return vec3(0.05);
  vec4 texel = texture(scena_shown, scena_uv);
  if ((scena_worn & ${WORN.shownSrgb}) != 0) texel.rgb = linear_to_srgb(texel.rgb);
  return srgb_to_linear(scena_show_channel < 0 ? texel.rgb : vec3(texel[scena_show_channel]));
}

void main() {${BEGIN(shading)}
  if (scena_show > 0) {
    scena_write(scena_show == 1 ? mix(alone, scena_tint.rgb, scena_tint.a) : scena_as_stored(), covered);
    return;
  }
  s.colour = mix(s.colour, scena_tint.rgb, scena_tint.a);
  vec3 lit = shade(s, l);
  ${shading.layers.filter((one) => one.shade).map((one) => `lit = ${within(one, "shade")}(s, l, lit);`).join("\n  ")}
  scena_write(lit, covered);
}`;

const OUTLINE = (shading: Shading) => `
uniform vec4 scena_line;

void main() {${BEGIN(shading)}
  scena_write(${shading.outline ? "outline(s, scena_line.rgb)" : "scena_line.rgb"}, covered);
}`;

function fields(kinds: Kinds): string {
  return Object.entries(kinds).map(([name, kind]) => {
    const [single, row = ""] = kind.split(/(?=\[)/);
    return `  ${single} ${name}${row};`;
  }).join("\n");
}

/**
 * Whether the outline of `shading` needs its own program: if it has an `outline`, or a `surface` that uses `s.opacity`.
 * The shared outline program would draw a full line where that surface is thinned.
 */
export function colours({ outline, surface, layers }: Shading): boolean {
  return outline !== null || [surface, ...layers.map((one) => one.surface)].some((text) => /\.\s*opacity\b/.test(text ?? ""));
}

type Text = { readonly name: string; readonly text: string };

/** The GLSL of a shading and of its layers, in the order the compiler numbers them from 1. Scena's own part is 0. */
function textsOf({ surface, shade, outline, layers }: Shading): { readonly own: readonly Text[]; readonly theirs: readonly Text[] } {
  const written = (parts: Readonly<Record<string, string | null>>) => Object.entries(parts).flatMap(([name, text]) => (text === null ? [] : [{ name, text }]));
  return {
    own: written({ surface, shade, outline }),
    theirs: layers.flatMap((one) => written({ surface: one.surface, shade: one.shade }).map(({ name, text }) => ({ name: `${one.name}'s ${name}`, text: textWithin(one, text) }))),
  };
}

/** The names for the source numbers in a compiler message. Each source counts its own lines. */
export function sourcesOf(shading: Shading): readonly string[] {
  const { own, theirs } = textsOf(shading);
  return ["Scena's own part", ...[...own, ...theirs].map(({ name }) => name)];
}

/** Every value and scene value of a shading, its layers' included. */
export function kindsOf(shading: Shading, which: "values" | "scene"): Kinds {
  return Object.assign({}, shading[which], ...shading.layers.map((one) => Object.fromEntries(Object.entries(one[which]).map(([name, kind]) => [within(one, name), kind]))));
}

/**
 * The fragment shader of the surface pass, or of the outline, for `shading`: declarations, its functions and its
 * layers', then `main`.
 */
export function fragmentOf(shading: Shading, samples: number, pass: "surface" | "outline" = "surface"): string {
  const { textures, facts } = shading;
  const { own, theirs } = textsOf(shading);
  const [values, scene] = [kindsOf(shading, "values"), kindsOf(shading, "scene")];
  return `${HEAD}${VIEW}
in vec3 scena_rest;
in vec3 scena_eye;
in vec3 scena_facing;
in vec4 scena_tangent;
in vec2 scena_uv;
in vec2 scena_uv2;
in vec4 scena_colour;

uniform mat4 scena_eyes;
uniform sampler2DShadow scena_shadow;
uniform sampler2D scena_occlusion;
uniform sampler2D scena_shown;
${COVERAGE}
${textures.map((name, at) => `uniform sampler2D ${name};\n#define has_${name} ((scena_worn & ${1 << (WORN.own + at)}) != 0)`).join("\n")}

layout(std140) uniform scena_Material {
  vec4 scena_fixed;
${fields(values)}
} material;
${Object.keys(scene).length > 0 ? `layout(std140) uniform scena_Scene {\n${fields(scene)}\n} scene;` : ""}
${Object.keys(facts).length > 0 ? `struct scena_Facts {\n${fields(facts)}\n} facts;` : ""}
${TRANSFER}
${NORMAL}
${GIVEN}
${HELPERS}
${SCREEN}
${own.map(({ text }, at) => `#line 1 ${at + 1}\n${text}\n`).join("")}
${own.flatMap(({ text }) => macrosOf(text)).map((name) => `#undef ${name}`).join("\n")}
${theirs.map(({ text }, at) => `#line 1 ${own.length + at + 1}\n${text}\n`).join("")}
#line 1 0
${covered(samples)}
${pass === "surface" ? SURFACE(shading) : OUTLINE(shading)}`;
}
