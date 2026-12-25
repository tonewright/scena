import { TRANSFER } from "../colour/transfer.ts";
import type { Kinds, Shading } from "../contract/shading.ts";
import { COVERAGE, HEAD, NORMAL, VIEW, WORN } from "./chunks.ts";

/** The words of a material's block before its shading's own values: colour and opacity. */
export const MATERIAL_HEAD = 4;

/** What a shading is handed, as its GLSL reads it. */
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
  float bias = 0.0015 + 0.006 * (1.0 - clamp(ndl, 0.0, 1.0));
  vec2 texel = 1.2 / vec2(textureSize(scena_shadow, 0));
  float sum = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) sum += texture(scena_shadow, vec3(at.xy + vec2(float(x), float(y)) * texel, at.z - bias));
  }
  return sum / 9.0;
}

float closed() {
  return !scena_occluded ? 0.0 : texture(scena_occlusion, gl_FragCoord.xy / scena_size.xy).r;
}

vec3 mapped(Surface s, vec3 way) {
  vec3 tangent = s.tangent.xyz - s.normal * dot(s.normal, s.tangent.xyz);
  if (dot(tangent, tangent) > 1e-10) {
    tangent = normalize(tangent);
    // A back face's normal was turned to the eye, and the hand of its frame with it.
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

const MAIN = (surface: boolean) => `
out vec4 scena_out;

vec3 scena_as_stored() {
  if ((scena_worn & ${WORN.shown}) == 0) return vec3(0.05);
  vec4 texel = texture(scena_shown, scena_uv);
  if ((scena_worn & ${WORN.shownSrgb}) != 0) texel.rgb = linear_to_srgb(texel.rgb);
  return srgb_to_linear(scena_show_channel < 0 ? texel.rgb : vec3(texel[scena_show_channel]));
}

void main() {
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
  ${surface ? "surface(s);" : ""}
  covered = scena_share(covered * clamp(s.opacity, 0.0, 1.0));
  s.colour = mix(s.colour, scena_tint.rgb, scena_tint.a);

  if (scena_show > 0) {
    scena_out = vec4(scena_show == 1 ? s.colour : scena_as_stored(), covered);
    return;
  }
  Light l = Light(scena_key.xyz, scena_key_colour.rgb, scena_fill.xyz, scena_fill_colour.rgb, scena_back.xyz, scena_back_colour.rgb, scena_view[2].xyz, scena_sky.rgb, scena_ground.rgb);
  scena_out = vec4(shade(s, l), covered);
}`;

function fields(kinds: Kinds): string {
  return Object.entries(kinds).map(([name, kind]) => {
    const [single, row = ""] = kind.split(/(?=\[)/);
    return `  ${single} ${name}${row};`;
  }).join("\n");
}

/** Which sources a driver's complaint may name: the shading's two texts are 1 and 2, and count their own lines. */
export const SOURCES = ["Scena's own part", "surface", "shade"] as const;

/** The surface pass's fragment shader for `shading`: its two functions, between what it declares and `main`. */
export function fragmentOf({ textures, values, scene, surface, shade }: Shading): string {
  return `${HEAD}${VIEW}
in vec3 scena_rest;
in vec3 scena_eye;
in vec3 scena_facing;
in vec4 scena_tangent;
in vec2 scena_uv;
in vec2 scena_uv2;
in vec4 scena_colour;

uniform mat4 scena_eyes;
uniform vec4 scena_tint;
uniform sampler2D scena_shown;
uniform sampler2DShadow scena_shadow;
uniform sampler2D scena_occlusion;
${COVERAGE}
${textures.map((name, at) => `uniform sampler2D ${name};\n#define has_${name} ((scena_worn & ${1 << (WORN.own + at)}) != 0)`).join("\n")}

layout(std140) uniform scena_Material {
  vec4 scena_fixed;
${fields(values)}
} material;
${Object.keys(scene).length > 0 ? `layout(std140) uniform scena_Scene {\n${fields(scene)}\n} scene;` : ""}
${TRANSFER}
${NORMAL}
${GIVEN}
${HELPERS}
${surface === null ? "" : `#line 1 1\n${surface}\n`}
#line 1 2
${shade}
#line 1 0
${MAIN(surface !== null)}`;
}
