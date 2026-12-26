import { MOST_TEXTURES } from "../contract/shading.ts";

/**
 * The texture unit of each sampler. They are fixed so that two samplers never share a unit: a shadow sampler and a
 * plain one on the same unit fail every draw. A fragment shader is guaranteed sixteen. The vertex shader reads the
 * pose, and uploads use `spare`.
 */
export const UNITS = { base: 0, cut: 1, shadow: 2, occlusion: 3, shown: 4, own: 5, pose: 5 + MOST_TEXTURES, spare: 6 + MOST_TEXTURES } as const;

/** Each uniform block's binding. */
export const BLOCKS = { view: 0, material: 1, scene: 2 } as const;
