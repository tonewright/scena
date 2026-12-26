import { TRANSFER } from "../colour/transfer.ts";
import { HEAD } from "../glsl/chunks.ts";

const SHEET = `${HEAD}
uniform highp sampler2D sheet;
uniform highp sampler2D made;
uniform highp sampler2D painted;
// The painted level, or -1.
uniform int painted_level;
uniform vec2 size;
// The largest file level read so far, the file's level count, the largest generated level, and the full level count.
uniform ivec4 levels;
uniform int srgb;
uniform int swapped;
${TRANSFER}

vec4 stored(vec4 texel) {
  return srgb == 1 ? vec4(linear_to_srgb(texel.rgb), texel.a) : texel;
}

int largest() {
  return min(levels.x < levels.y ? levels.x : levels.w, levels.z);
}

// The level to draw for a requested one. Levels between the file and the generated ones that are not read yet are
// skipped.
int held(int level) {
  int l = clamp(level, largest(), levels.w - 1);
  if (l < levels.y || l >= levels.z) return l;
  return levels.z < levels.w ? levels.z : levels.y - 1;
}

vec4 ordered(vec4 texel) {
  return swapped == 1 ? texel.bgra : texel;
}

ivec2 texel_of(vec2 at, vec2 side) {
  return ivec2(clamp(floor(at / size * side), vec2(0.0), side - 1.0));
}

vec4 fetched(vec2 at, int level) {
  if (painted_level >= 0) return texelFetch(painted, texel_of(at, vec2(textureSize(painted, 0))), 0);
  int l = held(level);
  ivec2 texel = texel_of(at, max(floor(size / exp2(float(l))), vec2(1.0)));
  // Counted from the texture's base level, as WebGL counts them.
  if (l >= levels.x && l < levels.y) return ordered(texelFetch(sheet, texel, l - levels.x));
  return texelFetch(made, texel, l - levels.z);
}

vec4 sampled(vec2 uv, float level) {
  if (painted_level >= 0) return textureLod(painted, uv, 0.0);
  float l = max(level, float(largest()));
  if (l >= float(levels.y) && l < float(levels.z)) l = float(held(int(ceil(l))));
  if (l >= float(levels.z)) return textureLod(made, uv, l - float(levels.z));
  return ordered(textureLod(sheet, uv, max(l - float(levels.x), 0.0)));
}`;

/** A canvas pixel's position on the sheet, in texels of its largest level, Y down. */
export const PLACE = `
uniform vec2 canvas;
uniform vec2 centre;
uniform float scale;

vec2 pixel() {
  return vec2(gl_FragCoord.x, canvas.y - gl_FragCoord.y);
}

vec2 place() {
  return centre + (pixel() - canvas * 0.5) * scale;
}`;

/** The sheet as `Look` asks for it. */
export const SHOW = `${SHEET}
${PLACE}
uniform int level;
uniform int channel;
uniform int checker;
uniform int categories;
uniform int single;
out vec4 shown;

vec3 category(float v) {
  float n = floor(v * 255.0 + 0.5) + 1.0;
  vec3 hue = clamp(abs(fract(fract(n * 0.618034) + vec3(0.0, 2.0, 1.0) / 3.0) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  return mix(vec3(0.9), hue, 0.6);
}

void main() {
  vec2 at = place();
  shown = vec4(0.0);
  if (any(lessThan(at, vec2(0.0))) || any(greaterThanEqual(at, size))) return;
  float wanted = level >= 0 ? float(level) : max(log2(scale), 0.0);
  bool whole = level >= 0 || scale <= 1.0 || categories == 1;
  vec4 s = stored(whole ? fetched(at, int(floor(wanted + 0.5))) : sampled(at / size, wanted));
  if (channel >= 0) {
    shown = vec4(categories == 1 ? category(s[channel]) : vec3(s[channel]), 1.0);
    return;
  }
  vec3 colour = single == 1 ? s.rrr : s.rgb;
  if (checker == 1) {
    vec2 cell = floor(pixel() / 8.0);
    colour = mix(vec3(mod(cell.x + cell.y, 2.0) < 1.0 ? 0.34 : 0.24), colour, s.a);
  }
  shown = vec4(colour, 1.0);
}`;

/** One texel, as its file stores it. */
export const PROBE = `${SHEET}
uniform vec2 at;
uniform int level;
out vec4 texel;

void main() {
  texel = stored(fetched(at, level));
}`;
