/** Alpha in the relief buffer carries both tags through 8-bit storage. */
export const TAGS = `
const float scena_front = 0.875;
const float scena_quiet_front = 0.6875;
// Allow RGBA8 rounding while staying below half the smallest tag gap (1/16).
const float scena_tag_tolerance = 0.02;
bool scena_marked(float tag) {
  return abs(tag - scena_front) < scena_tag_tolerance || abs(tag - scena_quiet_front) < scena_tag_tolerance;
}`;

/** Depth of a perspective projection, in signed eye coordinates. */
export const EYE_Z = `
float scena_eye_z(float depth) {
  return -scena_projection[3].z / (depth * 2.0 - 1.0 + scena_projection[2].z);
}

vec3 scena_eye_at(vec2 ndc, float z) {
  return vec3((ndc + scena_projection[2].xy) * -z / vec2(scena_projection[0].x, scena_projection[1].y), z);
}`;

/** Depth queries for a lit surface. Texture inspection uses the same unit in an unlit frame. */
export const SCREEN = `${EYE_Z}${TAGS}
bool scena_outside(vec2 at) {
  return any(lessThan(at, vec2(0.0))) || any(greaterThanEqual(at, scena_size.xy));
}

float scena_pixel() {
  return -2.0 * scena_eye.z / (scena_size.y * scena_projection[1].y);
}

float scena_drop(ivec2 at, float span) {
  if (scena_outside(vec2(at))) return 0.0;
  float depth = texelFetch(scena_shown, at, 0).r;
  if (depth == 1.0) return 1.0;
  float drop = (scena_eye.z - scena_eye_z(depth)) / scena_pixel();
  return smoothstep(2.0 * span + 0.5 * scena_size.z, 5.0 * span + scena_size.z, drop);
}

float silhouette(vec3 normal, float width) {
  if (!scena_has_depth || width <= 0.0) return 0.0;
  vec2 outward = normal.xy - scena_eye.xy * normal.z / scena_eye.z;
  if (dot(outward, outward) < 1e-8) return 0.0;
  vec2 way = normalize(outward);
  float edge = 0.0;
  // Interpolate coverage after the depth comparison. Blending raw depths creates false edges.
  for (int i = 0; i < 3; i++) {
    float span = width * scena_size.z * (float(i) + 0.5) / 3.0;
    vec2 sample_at = gl_FragCoord.xy - 0.5 + way * span;
    ivec2 at = ivec2(floor(sample_at));
    vec2 f = fract(sample_at);
    float a = mix(scena_drop(at, span), scena_drop(at + ivec2(1, 0), span), f.x);
    float b = mix(scena_drop(at + ivec2(0, 1), span), scena_drop(at + ivec2(1), span), f.x);
    edge += mix(a, b, f.y);
  }
  return edge / 3.0;
}

float scena_exposed(vec2 pixel) {
  if (scena_outside(pixel)) return 0.0;
  return textureLod(scena_occlusion, pixel / scena_size.xy, 0.0).a;
}

float scena_quadrants(vec2 d) {
  vec2 mirror = vec2(-d.x, d.y);
  vec2 p = gl_FragCoord.xy;
  return scena_exposed(p + d) + scena_exposed(p - d)
       + scena_exposed(p + mirror) + scena_exposed(p - mirror);
}

float detail_behind(float reach) {
  if (!scena_occluded) return 0.0;
  ivec2 at = ivec2(gl_FragCoord.xy);
  if (texelFetch(scena_occlusion, at, 0).b < 0.5) return 0.0;
  if (reach <= 0.0) return 1.0;
  // Match reflections and quarter turns. Stagger the angles so the
  // three rings sample different directions along a narrow gap.
  float visible = 0.0;
  for (int i = 0; i < 3; i++) {
    float turn = radians(float[3](22.5, 23.0, 25.0)[i]);
    float radius = (float(i) + 0.5) / 3.0;
    vec2 d = vec2(cos(turn), sin(turn)) * radius * reach * scena_size.z;
    visible += (scena_quadrants(d) + scena_quadrants(d.yx)) * (1.0 - radius);
  }
  // Eight directions per ring give twelve weighted taps. Five suffice for a clear gap.
  const float clear_gap = 5.0;
  return smoothstep(0.0, clear_gap, visible);
}

float scena_foreground(ivec2 at) {
  if (scena_outside(vec2(at))) return 0.0;
  vec4 mask = texelFetch(scena_occlusion, at, 0);
  float tag = scena_occluded ? mask.g : mask.a;
  if (abs(tag - scena_front) > scena_tag_tolerance) return 0.0;
  float z = scena_eye_z(texelFetch(scena_shown, at, 0).r);
  return smoothstep(0.5, 2.0, (z - scena_eye.z) / (scena_pixel() * scena_size.z));
}

float foreground_at(vec2 offset) {
  if (!scena_masked || !scena_has_depth) return 0.0;
  vec2 p = gl_FragCoord.xy - 0.5 + offset * scena_size.z;
  ivec2 at = ivec2(floor(p));
  vec2 f = fract(p);
  float a = mix(scena_foreground(at), scena_foreground(at + ivec2(1, 0)), f.x);
  float b = mix(scena_foreground(at + ivec2(0, 1)), scena_foreground(at + ivec2(1)), f.x);
  return mix(a, b, f.y);
}

float scena_hit(ivec2 at, vec3 n, float ray_z, float pixel, float thickness) {
  if (scena_outside(vec2(at))) return 0.0;
  float depth = texelFetch(scena_shown, at, 0).r;
  if (depth == 1.0) return 0.0;
  float z = scena_eye_z(depth);
  float gap = (z - ray_z) / pixel;
  if (gap <= 0.35 || gap >= 2.0 * thickness) return 0.0;
  if (scena_masked) {
    vec4 mask = texelFetch(scena_occlusion, at, 0);
    if ((scena_occluded ? mask.g : mask.a) < 0.75) return 0.0;
  }
  vec2 ndc = (vec2(at) + 0.5) * 2.0 / scena_size.xy - 1.0;
  vec3 other = scena_eye_at(ndc, z);
  float above = dot(n, other - scena_eye) / pixel;
  float hit = smoothstep(0.35, 0.9, gap) * (1.0 - smoothstep(thickness, 2.0 * thickness, gap));
  return hit * smoothstep(0.175, 0.625, above);
}

float contact_shadow(vec3 toward, float reach) {
  if (!scena_has_depth || reach <= 0.0 || dot(toward, toward) < 1e-8) return 0.0;
  vec3 n = scena_normal();
  vec3 direction = normalize(toward);
  float incident = dot(n, direction);
  if (incident <= 0.0) return 0.0;
  float pixel = scena_pixel() * scena_size.z;
  vec3 ray = direction * (reach * pixel);
  // Estimate blocker thickness in CSS pixels, with a minimum for thin edges.
  float thickness = max(1.5, 0.52 * reach);
  float blocked = 0.0;
  const int steps = 12;
  for (int i = 1; i <= steps; i++) {
    float t = float(i) / (float(steps) + 0.5);
    vec3 point = scena_eye + ray * t;
    vec4 clip = scena_projection * vec4(point, 1.0);
    if (clip.w <= 0.0 || abs(clip.z) > clip.w) break;
    vec2 at = (clip.xy / clip.w * 0.5 + 0.5) * scena_size.xy;
    if (any(lessThanEqual(at, vec2(-0.5))) || any(greaterThanEqual(at, scena_size.xy + 0.5))) break;
    vec2 sample_at = at - 0.5;
    ivec2 base = ivec2(floor(sample_at));
    vec2 f = fract(sample_at);
    // Compare each depth before filtering so gaps between casters stay open.
    float a = mix(scena_hit(base, n, point.z, pixel, thickness),
                  scena_hit(base + ivec2(1, 0), n, point.z, pixel, thickness), f.x);
    float b = mix(scena_hit(base + ivec2(0, 1), n, point.z, pixel, thickness),
                  scena_hit(base + ivec2(1), n, point.z, pixel, thickness), f.x);
    blocked += mix(a, b, f.y) * (1.0 - smoothstep(0.0, 1.0, t));
  }
  return (1.0 - exp2(-blocked)) * smoothstep(0.0, 0.25, incident);
}`;
