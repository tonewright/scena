import { GLTF, type Coverage, type Mat4, type Mesh, type Texture, type Vec3 } from "../../src/index.ts";
import { IDENTITY, multiply } from "../../src/math/matrix.ts";
import type { Opener, Part } from "./opened.ts";

type Accessor = { bufferView?: number; byteOffset?: number; componentType: number; normalized?: boolean; count: number; type: string; sparse?: unknown };
type View = { byteOffset?: number; byteLength: number; byteStride?: number };
type Primitive = { attributes: Record<string, number>; indices?: number; material?: number; mode?: number };
type Node = { children?: number[]; mesh?: number; skin?: number; matrix?: number[]; translation?: Vec3; rotation?: [number, number, number, number]; scale?: Vec3 };
type Worn = { index: number };
type Material = { pbrMetallicRoughness?: { baseColorTexture?: Worn; baseColorFactor?: number[] }; normalTexture?: Worn; alphaMode?: string };
type Document = {
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: Node[];
  meshes?: { primitives: Primitive[] }[];
  accessors?: Accessor[];
  bufferViews?: View[];
  materials?: Material[];
  textures?: { source?: number; sampler?: number }[];
  images?: { bufferView?: number }[];
  extensionsRequired?: string[];
};

const NUMBERS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array } as const;
const EACH: Readonly<Record<string, number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** Opens a binary glTF file at rest: meshes placed by their nodes, base colours and normal maps. */
export const glb: Opener = async (bytes) => {
  const { document, binary } = chunksOf(bytes);
  if (document.extensionsRequired?.length) throw new Error(`This file needs ${document.extensionsRequired.join(", ")}, which the playground does not read.`);
  const read = readerOf(document, binary);

  const meshes = new Map<string, Mesh>();
  const textures = new Map<string, Texture>();
  const pictures = new Map<number, Promise<ImageData>>();
  const texture = async (worn: Worn | undefined, srgb: boolean): Promise<string | undefined> => {
    const source = worn && document.textures?.[worn.index]?.source;
    const view = source === undefined ? undefined : document.images?.[source]?.bufferView;
    if (source === undefined || view === undefined) return undefined;
    const name = `${source} ${srgb ? "colour" : "numbers"}`;
    if (!textures.has(name)) {
      if (!pictures.has(source)) pictures.set(source, decoded(viewed(document, binary, view)));
      const { width, height, data } = await pictures.get(source)!;
      textures.set(name, { format: "rgba8", width, height, srgb, wrap: "repeat", data: new Uint8Array(data.buffer) });
    }
    return name;
  };

  const parts: Part[] = [];
  const primitives = await Promise.all((document.meshes ?? []).map(({ primitives: of }, at) => Promise.all(of.filter(({ mode = 4 }) => mode === 4).map(async ({ attributes, indices, material }, each): Promise<Part> => {
    const mesh = `${at}.${each}`;
    const positions = read(attributes.POSITION, 3) as Float32Array;
    meshes.set(mesh, {
      space: GLTF, positions,
      indices: indices === undefined ? Uint32Array.from({ length: positions.length / 3 }, (_, v) => v) : Uint32Array.from(read(indices, 1)),
      normals: snorm(read, attributes.NORMAL, 3),
      tangents: snorm(read, attributes.TANGENT, 4),
      uvs: attributes.TEXCOORD_0 === undefined ? undefined : Float32Array.from(read(attributes.TEXCOORD_0, 2)),
    });
    const { pbrMetallicRoughness: worn = {}, normalTexture, alphaMode } = document.materials?.[material ?? -1] ?? {};
    const [r, g, b] = worn.baseColorFactor ?? [1, 1, 1];
    const coverage: Coverage = alphaMode === "MASK" ? "cutout" : alphaMode === "BLEND" ? "blend" : "solid";
    return { mesh, colour: [r, g, b], coverage, base: await texture(worn.baseColorTexture, true), normal: await texture(normalTexture, false) };
  }))));

  const walked = new Set<number>();
  const walk = (at: number, above: Mat4) => {
    // Twice at each level of a deep file would be millions of parts.
    if (walked.has(at)) throw new Error("This file has a node in two places, which glTF does not allow.");
    walked.add(at);
    const node = document.nodes![at];
    const place = multiply(above, placeOf(node));
    // A skinned mesh ignores its node's transform.
    if (node.mesh !== undefined) for (const part of primitives[node.mesh]) parts.push({ ...part, place: node.skin === undefined ? place : undefined });
    for (const child of node.children ?? []) walk(child, place);
  };
  for (const root of document.scenes?.[document.scene ?? 0]?.nodes ?? []) walk(root, IDENTITY);
  if (parts.length === 0) throw new Error("This file has no mesh of triangles in its scene.");
  return {
    meshes: [...meshes.keys()], textures: [...textures.keys()], parts,
    hand(viewer) {
      for (const [name, one] of textures) viewer.texture(name, one);
      for (const [name, one] of meshes) viewer.mesh(name, one);
    },
  };
};

function chunksOf(bytes: ArrayBuffer): { document: Document; binary: Uint8Array } {
  const view = new DataView(bytes);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) throw new Error("This is no .glb file of glTF 2.0.");
  let document: Document | null = null;
  let binary = new Uint8Array(0);
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const [length, kind] = [view.getUint32(at, true), view.getUint32(at + 4, true)];
    const chunk = new Uint8Array(bytes, at + 8, length);
    if (kind === 0x4e4f534a) document = JSON.parse(new TextDecoder().decode(chunk)) as Document;
    else if (kind === 0x004e4942) binary = chunk;
    at += 8 + length;
  }
  if (!document) throw new Error("This .glb file says nothing of what it holds.");
  return { document, binary };
}

function viewed(document: Document, binary: Uint8Array, at: number): Uint8Array {
  const { byteOffset = 0, byteLength } = document.bufferViews![at];
  return binary.subarray(byteOffset, byteOffset + byteLength);
}

type Reader = (accessor: number, each: number) => ArrayLike<number> & Iterable<number>;

/** Reads an accessor as numbers, with normalized integers converted to 0 to 1. */
function readerOf(document: Document, binary: Uint8Array): Reader {
  return (at, each) => {
    const { bufferView, byteOffset = 0, componentType, normalized, count, type, sparse } = document.accessors![at];
    if (sparse || bufferView === undefined || EACH[type] < each) throw new Error("This file keeps a mesh in a way the playground does not read.");
    const Numbers = NUMBERS[componentType as keyof typeof NUMBERS];
    const bytes = viewed(document, binary, bufferView);
    const size = Numbers.BYTES_PER_ELEMENT;
    const stride = document.bufferViews![bufferView].byteStride ?? EACH[type] * size;
    // Written so that a number the file lacks, which makes the sum NaN, is refused too.
    if (!(stride >= EACH[type] * size && byteOffset + (count - 1) * stride + EACH[type] * size <= bytes.length)) throw new Error("This file is truncated or damaged.");
    const most = normalized ? 2 ** (size * 8 - (componentType % 2 === 0 ? 1 : 0)) - 1 : 1;
    const out = componentType === 5126 || normalized ? new Float32Array(count * each) : new Uint32Array(count * each);
    // Copied, because a typed array cannot start at every offset a file may use.
    const one = new Uint8Array(each * size);
    const numbers = new Numbers(one.buffer);
    for (let i = 0; i < count; i++) {
      const from = byteOffset + i * stride;
      one.set(bytes.subarray(from, from + one.length));
      for (let n = 0; n < each; n++) out[i * each + n] = numbers[n] / most;
    }
    return out;
  };
}

function snorm(read: Reader, accessor: number | undefined, each: 3 | 4): Int8Array | undefined {
  if (accessor === undefined) return undefined;
  const from = read(accessor, each);
  const out = new Int8Array((from.length / each) * 4);
  for (let i = 0; i < from.length; i++) out[Math.floor(i / each) * 4 + (i % each)] = Math.round(from[i] * 127);
  return out;
}

async function decoded(bytes: Uint8Array): Promise<ImageData> {
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)]), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
  canvas.drawImage(bitmap, 0, 0);
  return canvas.getImageData(0, 0, bitmap.width, bitmap.height);
}

function placeOf({ matrix, translation: [x, y, z] = [0, 0, 0], rotation: [i, j, k, w] = [0, 0, 0, 1], scale: [a, b, c] = [1, 1, 1] }: Node): Mat4 {
  if (matrix) return new Float32Array(matrix);
  return new Float32Array([
    (1 - 2 * (j * j + k * k)) * a, 2 * (i * j + k * w) * a, 2 * (i * k - j * w) * a, 0,
    2 * (i * j - k * w) * b, (1 - 2 * (i * i + k * k)) * b, 2 * (j * k + i * w) * b, 0,
    2 * (i * k + j * w) * c, 2 * (j * k - i * w) * c, (1 - 2 * (i * i + j * j)) * c, 0,
    x, y, z, 1,
  ]);
}
