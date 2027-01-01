import type { Key, KeyRun, Mesh } from "../contract/mesh.ts";
import type { Texture } from "../contract/texture.ts";

type ArrayData = Int8Array | Uint8Array | Uint16Array | Uint32Array | Float32Array;

// A view can be a tiny slice of a large shared packet. Transfer just the
// referenced ranges and leave the caller's buffers usable for restoration.
export class Upload {
  readonly buffers: ArrayBuffer[] = [];

  private copy<T extends ArrayData | undefined>(source: T): T {
    const data = source?.slice();
    if (data) this.buffers.push(data.buffer);
    return data as T;
  }

  mesh(m: Mesh): Mesh {
    return {
      space: m.space, box: m.box, positions: this.copy(m.positions), indices: this.copy(m.indices),
      normals: this.copy(m.normals), tangents: this.copy(m.tangents), colours: this.copy(m.colours),
      uvs: this.copy(m.uvs), uvs2: this.copy(m.uvs2),
      skin: m.skin && { joints: this.copy(m.skin.joints), weights: this.copy(m.skin.weights) },
    };
  }

  texture(t: Texture): Texture {
    return { ...t, data: this.copy(t.data) };
  }

  key(k: Key): Key {
    return { name: k.name, vertices: this.copy(k.vertices), deltas: this.copy(k.deltas), facing: this.copy(k.facing) };
  }

  run(r: KeyRun): KeyRun {
    return { from: r.from, deltas: this.copy(r.deltas), facing: this.copy(r.facing) };
  }
}
