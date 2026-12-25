import { TRANSFER } from "../colour/transfer.ts";

export const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
`;

/** Where each attribute of a mesh is read, in every program that draws one. */
export const ATTRIBUTES = { position: 0, normal: 1, uv: 2, tangent: 3, colour: 4, joints: 5, joints2: 6, weights: 7, weights2: 8, uv2: 9, heat: 10 } as const;

/** Bones a row of the pose's texture, three texels each, inside the 2,048 a side WebGL2 promises. */
export const BONES_A_ROW = 512;

/** What every pass reads of a frame, in one block sent once. `VIEW_WORDS` is its size. */
export const VIEW = `
layout(std140) uniform scena_View {
  mat4 scena_view;
  mat4 scena_projection;
  mat4 scena_to_shadow;
  vec4 scena_key;
  vec4 scena_key_colour;
  vec4 scena_fill;
  vec4 scena_fill_colour;
  vec4 scena_back;
  vec4 scena_back_colour;
  vec4 scena_sky;
  vec4 scena_ground;
  vec4 scena_size;
};
// What a light's colour leaves room for beside it.
#define scena_shadowed (scena_key.w > 0.5)
#define scena_occluded (scena_key_colour.w > 0.5)
#define scena_show int(scena_sky.w)
#define scena_show_channel int(scena_ground.w)`;
export const VIEW_WORDS = 48 + 9 * 4;

/** The bits of `scena_worn`: what a draw's material turned out to have. A shading's own textures follow. */
export const WORN = { base: 1, cut: 2, cutout: 4, blend: 8, shown: 16, shownSrgb: 32, own: 6 } as const;

/** How much of a pixel is there, by the base colour's alpha and the cut: one rule for every pass. */
export const COVERAGE = `
uniform sampler2D scena_base;
uniform sampler2D scena_cut;
uniform int scena_worn;
uniform float scena_cutoff;

float scena_sharp(float alpha, float from) {
  return clamp((alpha - from) / max(fwidth(alpha), 1e-4) + 0.5, 0.0, 1.0);
}

float scena_kept(vec2 uv) {
  return (scena_worn & ${WORN.cut}) != 0 ? scena_sharp(texture(scena_cut, uv).r, 0.5) : 1.0;
}

float scena_covered(vec2 uv) {
  bool holed = (scena_worn & ${WORN.base}) != 0 && (scena_worn & ${WORN.cutout | WORN.blend}) != 0;
  return (holed ? scena_sharp(texture(scena_base, uv).a, scena_cutoff) : 1.0) * scena_kept(uv);
}

// Four samples tell five shares apart: nudged by another quarter of a step in each of four pixels, seventeen. The
// outline is nudged as its surface is, or it shows through it.
float scena_share(float covered) {
  ivec2 at = ivec2(gl_FragCoord.xy) & 1;
  return covered > 0.0 && covered < 1.0 ? covered + (float((at.x ^ at.y) * 2 + at.y) - 1.5) / 16.0 : covered;
}`;

/**
 * The vertex shader of every pass that draws a mesh: reshaped positions, posed, in the eye's space. `place` sets
 * `gl_Position`, and `declared` is what it needs.
 */
export function vertexOf(place = "gl_Position = scena_projection * vec4(scena_eye, 1.0);", declared = ""): string {
  const { position, normal, uv, tangent, colour, joints, joints2, weights, weights2, uv2 } = ATTRIBUTES;
  return `${HEAD}${VIEW}
layout(location = ${position}) in vec3 scena_a_position;
layout(location = ${normal}) in vec4 scena_a_normal;
layout(location = ${uv}) in vec2 scena_a_uv;
layout(location = ${tangent}) in vec4 scena_a_tangent;
layout(location = ${colour}) in vec4 scena_a_colour;
layout(location = ${joints}) in uvec4 scena_a_joints;
layout(location = ${joints2}) in uvec4 scena_a_joints2;
layout(location = ${weights}) in vec4 scena_a_weights;
layout(location = ${weights2}) in vec4 scena_a_weights2;
layout(location = ${uv2}) in vec2 scena_a_uv2;

uniform mat4 scena_eyes;
uniform mat3 scena_turn;
uniform float scena_hand;
uniform sampler2D scena_pose;
uniform int scena_bones;

out vec3 scena_rest;
out vec3 scena_eye;
out vec3 scena_facing;
out vec4 scena_tangent;
out vec2 scena_uv;
out vec2 scena_uv2;
out vec4 scena_colour;
${declared}

void scena_blend(inout mat3x4 sum, inout float total, uint bone, float weight) {
  if (weight <= 0.0 || int(bone) >= scena_bones) return;
  ivec2 at = ivec2(int(bone % ${BONES_A_ROW}u) * 3, int(bone / ${BONES_A_ROW}u));
  sum += mat3x4(texelFetch(scena_pose, at, 0), texelFetch(scena_pose, at + ivec2(1, 0), 0), texelFetch(scena_pose, at + ivec2(2, 0), 0)) * weight;
  total += weight;
}

void main() {
  vec3 position = scena_a_position;
  vec3 normal = scena_a_normal.xyz;
  vec3 tangent = scena_a_tangent.xyz;
  if (scena_bones > 0) {
    mat3x4 sum = mat3x4(0.0);
    float total = 0.0;
    for (int i = 0; i < 4; i++) {
      scena_blend(sum, total, scena_a_joints[i], scena_a_weights[i]);
      scena_blend(sum, total, scena_a_joints2[i], scena_a_weights2[i]);
    }
    if (total > 0.0) {
      sum *= 1.0 / total;
      // The rows are its columns here, so a vector goes on the left.
      position = vec4(position, 1.0) * sum;
      normal = normal * mat3(sum);
      tangent = tangent * mat3(sum);
    }
  }
  scena_rest = scena_a_position;
  scena_eye = (scena_eyes * vec4(position, 1.0)).xyz;
  scena_facing = scena_turn * normal;
  scena_tangent = vec4(mat3(scena_eyes) * tangent, scena_a_tangent.w * scena_hand);
  scena_uv = scena_a_uv;
  scena_uv2 = scena_a_uv2;
  scena_colour = scena_a_colour;
  ${place}
}`;
}

/** A triangle over the whole target, from the vertex's number alone. */
export const TRIANGLE = `${HEAD}
out vec2 uv;

void main() {
  uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

/** The way a pixel faces, unit length and turned to the eye; a mesh with no normals is flat by its own triangle. */
export const NORMAL = `
vec3 scena_normal() {
  if (dot(scena_facing, scena_facing) < 1e-12) return normalize(cross(dFdx(scena_eye), dFdy(scena_eye)));
  return normalize(gl_FrontFacing ? scena_facing : -scena_facing);
}`;

/** The curves between sRGB and linear light, and the one that eases bright light into a screen's range. */
export const COLOUR = `${TRANSFER}

const float SCENA_WHITE = 2.2;

vec3 scena_tone(vec3 c) {
  return c * (1.0 + c / (SCENA_WHITE * SCENA_WHITE)) / (1.0 + c);
}`;
