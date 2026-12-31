import { WORN } from "./chunks.ts";

/** Alpha on output zero controls the sample mask. Only output one is resolved. */
export function covered(samples: number): string {
  // Offset a 2 by 2 block by quarters of a sample. Four samples then give seventeen coverage levels.
  // Without multisampling there is no hardware mask, so discard against the same pattern instead.
  const steps = 4 * Math.max(1, samples);
  return `
layout(location = 0) out vec4 scena_mask;
layout(location = 1) out vec4 scena_out;

void scena_write(vec3 colour, float coverage) {
  if ((scena_worn & ${WORN.over}) != 0) {
    if (coverage <= 0.0) discard;
    scena_mask = vec4(0.0);
    scena_out = vec4(colour, coverage);
    return;
  }
  ivec2 at = ivec2(gl_FragCoord.xy) & 1;
  float offset = (float((at.x ^ at.y) * 2 + at.y) - 1.5) / ${steps}.0;
  float share = coverage > 0.0 && coverage < 1.0 ? coverage + offset : coverage;
  ${samples > 1 ? "" : "if (share < 0.5) discard;"}
  scena_mask = vec4(0.0, 0.0, 0.0, share);
  scena_out = vec4(colour, 0.0);
}`;
}
