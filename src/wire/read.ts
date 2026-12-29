import { ScenaError } from "../contract/error.ts";
import type { Axis, Key, Mesh, Space } from "../contract/mesh.ts";
import type { Channel, Format, Texture } from "../contract/texture.ts";
import type { Vec3 } from "../math/vector.ts";

/** A decoded payload. Its arrays are views of the received bytes. */
export type Payload = {
  readonly meshes: ReadonlyMap<string, Mesh>;
  /** Shape keys by mesh name. The mesh may be in another payload. */
  readonly keys: ReadonlyMap<string, readonly Key[]>;
  readonly textures: ReadonlyMap<string, Texture>;
  /** The writer's own bytes for this tag and number, or null. */
  own(tag: string, of?: number): Uint8Array | null;
};

const MAGIC = 0x414e4353;
const VERSION = 1;
const HEAD = 8;
const ENTRY = 16;

const AXES: readonly Axis[] = ["+x", "-x", "+y", "-y", "+z", "-z"];
const FORMATS: Readonly<Record<number, Format>> = { 0: "rgba8", 1: "bc1", 2: "bc2", 3: "bc3", 4: "bc4", 5: "bc5", 7: "bc7" };

type Place = { readonly at: number; readonly length: number };
type View<T> = { new (buffer: ArrayBufferLike, at: number, length: number): T; readonly BYTES_PER_ELEMENT: number };

/** Decode a payload. Throws a `ScenaError` if the bytes are not one, or are of another version. */
export function read(buffer: ArrayBufferLike): Payload {
  const view = new DataView(buffer);
  if (buffer.byteLength < HEAD || view.getUint32(0, true) !== MAGIC) throw new ScenaError("These bytes are not a Scena payload.", { code: "INVALID_PAYLOAD" });
  const version = view.getUint16(4, true);
  if (version !== VERSION) throw new ScenaError(`This payload has version ${version}, and this Scena reads version ${VERSION}.`, { code: "INVALID_PAYLOAD" });
  const count = view.getUint16(6, true);
  if (HEAD + count * ENTRY > buffer.byteLength) throw cut();

  const things = new Map<number, Map<string, Place>>();
  const own = new Map<string, Place>();
  let held = HEAD + count * ENTRY;
  for (let i = 0; i < count; i++) {
    const entry = HEAD + i * ENTRY;
    const tag = String.fromCharCode(view.getUint8(entry), view.getUint8(entry + 1), view.getUint8(entry + 2), view.getUint8(entry + 3));
    const [of, at, length] = [4, 8, 12].map((from) => view.getUint32(entry + from, true));
    held += length;
    // Entries that share bytes would take many times the payload's memory once copied to the GPU.
    if (at + length > buffer.byteLength || held > buffer.byteLength) throw cut();
    if (tag.startsWith("x")) {
      own.set(`${tag}${of}`, { at, length });
      continue;
    }
    let thing = things.get(of);
    if (!thing) things.set(of, (thing = new Map()));
    thing.set(tag, { at, length });
  }

  const some = <T>(thing: Map<string, Place>, tag: string, Array: View<T>): T | undefined => {
    const place = thing.get(tag);
    if (!place) return undefined;
    const { BYTES_PER_ELEMENT: each } = Array;
    if (place.at % each !== 0 || place.length % each !== 0) throw cut();
    return new Array(buffer, place.at, place.length / each);
  };
  const one = <T>(thing: Map<string, Place>, tag: string, Array: View<T>): T => {
    const found = some(thing, tag, Array);
    if (!found) throw cut();
    return found;
  };

  const text = new TextDecoder();
  // Copied first, because `TextDecoder` refuses shared memory.
  const said = (thing: Map<string, Place>, tag: string) => text.decode(Uint8Array.from(one(thing, tag, Uint8Array)));
  const meshes = new Map<string, Mesh>();
  const keys = new Map<string, Key[]>();
  const textures = new Map<string, Texture>();
  for (const thing of things.values()) {
    if (thing.has("MESH")) {
      const [word] = record(one(thing, "MESH", Uint32Array), 7);
      const [a, b, c, d, e, f] = one(thing, "MESH", Float32Array).subarray(1);
      const [joints, weights] = [some(thing, "JNT ", Uint16Array), some(thing, "WGT ", Uint8Array)];
      if (!joints !== !weights) throw cut();
      meshes.set(said(thing, "NAME"), {
        space: spaceOf(word),
        positions: one(thing, "POS ", Float32Array),
        indices: one(thing, "IDX ", Uint32Array),
        normals: some(thing, "NRM ", Int8Array),
        tangents: some(thing, "TAN ", Int8Array),
        uvs: some(thing, "UV0 ", Float32Array),
        uvs2: some(thing, "UV1 ", Float32Array),
        colours: some(thing, "COL ", Uint8Array),
        skin: joints && weights ? { joints, weights } : undefined,
        box: { min: [a, b, c] as Vec3, max: [d, e, f] as Vec3 },
      });
    } else if (thing.has("KEY ")) {
      const mesh = said(thing, "KEY ");
      const key = { name: said(thing, "NAME"), vertices: one(thing, "KVTX", Uint32Array), deltas: one(thing, "KDLT", Float32Array), facing: some(thing, "KFAC", Int8Array) };
      const held = keys.get(mesh);
      if (held) held.push(key);
      else keys.set(mesh, [key]);
    } else if (thing.has("TEX ")) {
      const name = said(thing, "NAME");
      textures.set(name, textureOf(name, record(one(thing, "TEX ", Uint32Array), 8), one(thing, "TXL ", Uint8Array)));
    }
  }
  return {
    meshes, keys, textures,
    own: (tag, of = 0) => {
      const place = own.get(`${tag}${of}`);
      return place ? new Uint8Array(buffer, place.at, place.length) : null;
    },
  };
}

function spaceOf(word: number): Space {
  const [up, facing] = [AXES[word & 15], AXES[(word >> 4) & 15]];
  if (!up || !facing) throw cut();
  return { up, facing, hand: word & 256 ? "left" : "right", winding: word & 512 ? "cw" : "ccw" };
}

function textureOf(name: string, words: Uint32Array, data: Uint8Array): Texture {
  const [format, width, height, levels, across, down, reading] = words;
  const [from] = new Float32Array(words.buffer, words.byteOffset + 28, 1);
  const known = FORMATS[format];
  if (!known) throw new ScenaError(`The texture ${name} is in a format this Scena does not know: ${format}.`, { code: "INVALID_PAYLOAD" });
  const keep = (reading >> 4) & 7;
  if (keep > 4) throw cut();
  return {
    format: known, width, height, levels, data,
    drawn: across === width && down === height ? undefined : [across, down],
    srgb: (reading & 1) !== 0,
    keep: keep === 0 ? undefined : { channel: (keep - 1) as Channel, from },
    wrap: reading & 2 ? "repeat" : "clamp",
  };
}

function record(words: Uint32Array, count: number): Uint32Array {
  if (words.length < count) throw cut();
  return words;
}

function cut(): ScenaError {
  return new ScenaError("This payload is truncated or damaged.", { code: "INVALID_PAYLOAD" });
}
