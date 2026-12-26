import type { Draw, Key, Material, Mesh, Texture } from "../src/index.ts";

const RINGS = 400;
const SEGMENTS = 400;
const BONES = 369;
export const PARTS = 44;
export const LAYERS = 16;

/** A mesh about the size of a game character's: 160,000 vertices with eight bone slots each, in a left-handed space. */
export function character(): Mesh {
  const vertices = RINGS * SEGMENTS;
  const positions = new Float32Array(vertices * 3);
  const normals = new Int8Array(vertices * 4);
  const tangents = new Int8Array(vertices * 4);
  const uvs = new Float32Array(vertices * 2);
  const joints = new Uint16Array(vertices * 8);
  const weights = new Uint8Array(vertices * 8);
  for (let v = 0; v < vertices; v++) {
    const [ring, segment] = [Math.floor(v / SEGMENTS), v % SEGMENTS];
    const [down, round] = [(ring / (RINGS - 1)) * Math.PI, (segment / SEGMENTS) * Math.PI * 2];
    const n = [Math.sin(down) * Math.cos(round), Math.sin(down) * Math.sin(round), Math.cos(down)];
    positions.set([n[0] * 40, n[1] * 25, 90 + n[2] * 90], v * 3);
    normals.set([n[0] * 127, n[1] * 127, n[2] * 127, 127], v * 4);
    tangents.set([-Math.sin(round) * 127, Math.cos(round) * 127, 0, 127], v * 4);
    uvs.set([segment / SEGMENTS, ring / RINGS], v * 2);
    joints.set([ring % BONES, (ring + 1) % BONES], v * 8);
    weights.set([170, 85], v * 8);
  }
  const indices = new Uint32Array((RINGS - 1) * SEGMENTS * 6);
  for (let ring = 0, i = 0; ring < RINGS - 1; ring++) {
    for (let segment = 0; segment < SEGMENTS; segment++, i += 6) {
      const [a, b] = [ring * SEGMENTS + segment, ring * SEGMENTS + ((segment + 1) % SEGMENTS)];
      indices.set([a, b, a + SEGMENTS, b, b + SEGMENTS, a + SEGMENTS], i);
    }
  }
  return { space: { up: "+z", facing: "+y", hand: "left", winding: "cw" }, positions, normals, tangents, uvs, indices, skin: { joints, weights } };
}

/** A different pose for each `n`. */
export function pose(n: number): Float32Array {
  const out = new Float32Array(BONES * 12);
  for (let bone = 0; bone < BONES; bone++) {
    const a = Math.sin(n * 0.2 + bone * 0.05) * 0.2;
    out.set([Math.cos(a), -Math.sin(a), 0, 0, Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, Math.sin(n * 0.1) * 5], bone * 12);
  }
  return out;
}

/** Four shape keys, each over a quarter of the mesh. */
export function keys(vertices: number): Key[] {
  const each = vertices / 4;
  return [0, 1, 2, 3].map((k) => ({ name: `key${k}`, vertices: Uint32Array.from({ length: each }, (_, i) => k * each + i), deltas: new Float32Array(each * 3).fill(1) }));
}

export function sheet(side: number, srgb: boolean): Texture {
  const data = new Uint8Array(side * side * 4);
  for (let at = 0; at < data.length; at += 4) data.set([(at >> 6) & 255, 255 - ((at >> 6) & 255), srgb ? (at >> 14) & 255 : 255, 255], at);
  return { format: "rgba8", width: side, height: side, srgb, data };
}

/** The mesh in as many parts as a character has, one of them highlighted. */
export function draws(indices: number, materials: readonly Material[], lit: number): Draw[] {
  const each = Math.floor(indices / 3 / PARTS) * 3;
  return Array.from({ length: PARTS }, (_, at) => ({
    mesh: "character", id: at,
    first: at * each,
    count: at === PARTS - 1 ? undefined : each,
    material: materials[at % materials.length],
    tint: at === lit ? { colour: [0.08, 0.67, 0.75], share: 0.4 } : undefined,
  }));
}
