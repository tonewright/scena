/** Reads what the Rust crate `scena-wire` writes, and adds it to a viewer. */
import type { Viewer } from "../viewer/viewer.ts";
import { read, type Payload } from "./read.ts";

export { read, type Payload };

/**
 * Add every mesh, shape key and texture of `payload` to `viewer` by name. Keys may belong to a mesh added earlier, and
 * replace the ones it had. Keep the payload's buffer until the viewer's `ready()` resolves.
 */
export function load(viewer: Viewer, { meshes, keys, textures }: Payload): void {
  for (const [name, texture] of textures) viewer.texture(name, texture);
  for (const [name, mesh] of meshes) viewer.mesh(name, mesh);
  for (const [name, moves] of keys) viewer.keys(name, moves);
}
