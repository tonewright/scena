/** Draws textured models from any game or tool on a canvas, each part with its own shading. Start with `Viewer`. */
export { Viewer, type Missing, type Options, type Picture, type Ray, type Target, type View } from "./viewer/viewer.ts";

export { layer, layered, MOST_TEXTURES, shading, type Coverage, type Facts, type Kind, type Kinds, type Layer, type LayerRecipe, type Material, type Recipe, type Shading, type Single, type Values, type Worn } from "./contract/shading.ts";
export { plain, STUDIO } from "./shadings/plain.ts";

export { GLTF, SCENA, type Axis, type Key, type KeyRun, type Mesh, type Space } from "./contract/mesh.ts";
export { stood } from "./contract/stands.ts";
export { reshaped } from "./keys/shape.ts";
export type { Channel, Format, Rect, Texture } from "./contract/texture.ts";
export type { Beam, Camera, Draw, Finish, Frame, Heat, Light, Lines, Outline, Overlay } from "./contract/frame.ts";
export { ScenaError } from "./contract/error.ts";

export { controls, type Controls } from "./camera/controls.ts";
export * as orbit from "./camera/orbit.ts";
export { boxOf, type Box } from "./math/box.ts";
export type { Mat4 } from "./math/matrix.ts";
export type { Vec3, Vec4 } from "./math/vector.ts";
export { css, toLinear, toSrgb } from "./colour/transfer.ts";

export { WorkerViewer } from "./viewer/worker.ts";
export { serveViewer } from "./viewer/serve.ts";
