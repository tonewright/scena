import { MOST_TEXTURES } from "../contract/shading.ts";

/**
 * The texture unit each sampler reads, fixed so that none is bound twice for two: a shadow sampler and a plain one on
 * one unit fail every draw. A fragment is promised sixteen; the pose is read by the vertices, and `spare` by an upload.
 */
export const UNITS = { base: 0, cut: 1, shadow: 2, occlusion: 3, shown: 4, own: 5, pose: 5 + MOST_TEXTURES, spare: 6 + MOST_TEXTURES } as const;

/** Where each uniform block is bound. */
export const BLOCKS = { view: 0, material: 1, scene: 2 } as const;
