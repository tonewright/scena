/** What the outline's vertex shader declares beyond a mesh's own inputs. */
export const SHELL_NEEDS = "uniform vec2 scena_wide;\nuniform int scena_taper;";

/**
 * A mesh pushed out along its normals, to draw its outline. This is not an inverted hull: culling would leave holes in
 * single-sided cards. The pushed-out mesh is moved behind the surface instead.
 */
export const SHELL = `vec4 clip = scena_projection * vec4(scena_eye, 1.0);
  vec2 way = (scena_projection * vec4(scena_facing, 0.0)).xy;
  float along = length(way);
  float wide = scena_taper < 0 ? 1.0 : scena_a_colour[scena_taper];
  if (along > 1e-6) clip.xy += way / along * scena_wide * wide * clip.w;
  clip.z += 0.004 * clip.w;
  gl_Position = clip;`;
