/** Reads what the Rust crate `scena-wire` writes, and loads it into a viewer. */
import type { Viewer } from "../viewer/viewer.ts";
import { read, type Payload } from "./read.ts";

export { read, type Payload };

/** Hold every mesh, shape key and texture of `payload` by its own name; keys of a mesh held already are laid on it. */
export function load(viewer: Viewer, { meshes, keys, textures }: Payload): void {
  for (const [name, texture] of textures) viewer.texture(name, texture);
  for (const [name, mesh] of meshes) viewer.mesh(name, mesh);
  for (const [name, moves] of keys) viewer.keys(name, moves);
}
