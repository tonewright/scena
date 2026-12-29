import { ScenaError } from "../contract/error.ts";
import type { Key, KeyRun } from "../contract/mesh.ts";

/** A mesh's normals and tangents, four signed bytes per vertex each. */
export type Facing = { readonly normals: Int8Array; readonly tangents: Int8Array };

/** A range of vertices to upload, starting at `first`, with normals and tangents if a key changes them. */
export type Laid = { readonly first: number; readonly positions: Float32Array; readonly facing?: Facing };

type Range = { first: number; end: number };
type Run = Range & { from: number; to: number };
/** A range of vertices that no key crosses the edge of, and the key ranges that move it, in key order. */
type Stretch = Range & { readonly positions: Float32Array; readonly runs: Placed[] };
type Placed = Run & { readonly key: Key; readonly order: number; weight: number; changed: boolean };

// Each range is a separate upload, which is worth it to skip at least this many vertices (12 KB).
const APART = 1024;
// The longest range. A partial write to a long key then updates only part of it.
const LONGEST = 8192;

/** `positions` with `keys` applied at their weights, as a frame's `morphs` would apply them. */
export function reshaped(positions: Float32Array, keys: readonly Key[], weights: ReadonlyMap<string, number>): Float32Array {
  const out = positions.slice();
  for (const key of keys) {
    const weight = weights.get(key.name) ?? 0;
    if (weight !== 0) add({ key, from: 0, to: key.vertices.length, weight }, out, 0, out.length / 3);
  }
  return out;
}

/** Refuse offsets, normals and tangents that are not for `count` vertices. */
export function checkRun(name: string, count: number, deltas: Float32Array, facing: Int8Array | undefined): void {
  if (deltas.length !== count * 3) throw new ScenaError(`The key ${name} moves ${count} vertices and has ${deltas.length} numbers of deltas, which needs 3 per vertex.`, { code: "INVALID_MESH" });
  if (facing && facing.length !== count * 8) throw new ScenaError(`The key ${name} moves ${count} vertices and has ${facing.length} numbers of facing, which needs 8 per vertex.`, { code: "INVALID_MESH" });
}

/** A mesh's shape keys over its rest positions. Only the parts whose weights or deltas changed are computed again. */
export class Shape {
  private readonly keys: readonly Key[];
  private readonly stretches: Stretch[];

  /** Copies the keys, because `write` changes them. `rest` and `faces` are not changed. */
  constructor(private readonly rest: Float32Array, private readonly faces: Facing, keys: readonly Key[]) {
    this.keys = keys.map(({ name, vertices, deltas, facing }) => ({ name, vertices: vertices.slice(), deltas: deltas.slice(), facing: facing?.slice() }));
    const moving = this.keys.flatMap((key, order) => (key.vertices.length > 0 ? runsOf(key.vertices).map((run) => ({ key, order, weight: 0, changed: false, ...run })) : []));
    const ranges = joined(moving);
    // Keep independently editable stretches side by side so a weight change can upload them together.
    const storage = new Float32Array(ranges.reduce((size, range) => size + (range.end - range.first) * 3, 0));
    let offset = 0;
    this.stretches = ranges.map(({ first, end, of }) => {
      const length = (end - first) * 3;
      const positions = storage.subarray(offset, offset + length);
      offset += length;
      return { first, end, positions, runs: of.sort((a, b) => a.order - b.order) };
    });
  }

  /** What to upload for `weights`, with every key applied. Empty if nothing changed. */
  at(weights: ReadonlyMap<string, number>): Laid[] {
    const changes: Laid[] = [];
    for (const stretch of this.stretches) {
      let some = false;
      for (const run of stretch.runs) {
        const next = weights.get(run.key.name) ?? 0;
        run.changed = next !== run.weight;
        run.weight = next;
        some ||= run.changed;
      }
      if (!some) continue;
      for (const range of joined(stretch.runs.filter((run) => run.changed))) {
        append(changes, this.laid(stretch, range));
      }
    }
    return changes;
  }

  /** Overwrite a range of the key `name`. The next `at` computes the vertices it moves. */
  write(name: string, { from, deltas, facing }: KeyRun): void {
    const named = this.keys.filter((key) => key.name === name);
    if (named.length !== 1) throw new ScenaError(`${named.length === 0 ? "No key is" : "Several keys are"} named ${name}.`, { code: "INVALID_MESH" });
    const [key] = named;
    checkRun(name, Math.floor(deltas.length / 3), deltas, facing);
    const to = from + deltas.length / 3;
    if (from < 0 || to > key.vertices.length) throw new ScenaError(`The key ${name} has ${key.vertices.length} moves, and ${from} to ${to} was written.`, { code: "INVALID_MESH" });
    key.deltas.set(deltas, from * 3);
    if (facing) key.facing?.set(facing, from * 8);
    for (const { runs } of this.stretches) for (const run of runs) if (run.key === key && run.from < to && from < run.to) run.weight = NaN;
  }

  private laid({ first: begun, positions: into, runs }: Stretch, { first, end, of }: Range & { of: Placed[] }): Laid {
    const positions = into.subarray((first - begun) * 3, (end - begun) * 3);
    positions.set(this.rest.subarray(first * 3, end * 3));
    const reaching = runs.filter((run) => run.weight !== 0 && run.first < end && first < run.end);
    for (const run of reaching) add(run, positions, first, end);
    return of.some((run) => run.key.facing) ? { first, positions, facing: this.facing(reaching, first, end) } : { first, positions };
  }

  /**
   * The normals and tangents of the last key that sets them for each vertex. Goes from the last key back, so that no
   * vertex is written twice.
   */
  private facing(runs: readonly Placed[], first: number, end: number): Facing {
    const normals = this.faces.normals.slice(first * 4, end * 4);
    const tangents = this.faces.tangents.slice(first * 4, end * 4);
    // Written as one 32-bit number, because a vertex's four bytes always change together.
    const [facingNormal, facingTangent] = [wide(normals), wide(tangents)];
    const turned = new Uint8Array(end - first);
    for (let at = runs.length - 1; at >= 0; at--) {
      const { key: { vertices, facing }, from, to } = runs[at];
      if (!facing) continue;
      const turns = wide(facing);
      for (let i = from; i < to; i++) {
        const v = vertices[i] - first;
        if (v < 0 || v >= turned.length || turned[v] === 1) continue;
        turned[v] = 1;
        if (v < facingNormal.length) facingNormal[v] = turns[i * 2];
        if (v < facingTangent.length) facingTangent[v] = turns[i * 2 + 1];
      }
    }
    return { normals, tangents };
  }
}

/** The same bytes as 32-bit numbers. The array must start its own buffer. */
function wide({ buffer, byteOffset, length }: Int8Array): Int32Array {
  return new Int32Array(buffer, byteOffset, length >> 2);
}

function append(changes: Laid[], next: Laid): void {
  const last = changes.at(-1);
  if (!last || last.facing || next.facing || last.first + last.positions.length / 3 !== next.first) {
    changes.push(next);
    return;
  }
  const { buffer, byteOffset, length } = last.positions;
  changes[changes.length - 1] = { first: last.first, positions: new Float32Array(buffer, byteOffset, length + next.positions.length) };
}

function runsOf(vertices: Uint32Array): Run[] {
  const out: Run[] = [];
  let from = 0;
  for (let i = 1; i < vertices.length; i++) {
    if (vertices[i] < vertices[i - 1]) return [{ ...reach(vertices), from: 0, to: vertices.length }];
    if (vertices[i] - vertices[i - 1] <= APART && i - from < LONGEST) continue;
    out.push({ first: vertices[from], end: vertices[i - 1] + 1, from, to: i });
    from = i;
  }
  return [...out, { first: vertices[from], end: vertices[vertices.length - 1] + 1, from, to: vertices.length }];
}

function reach(vertices: Uint32Array): Range {
  let first = vertices[0];
  let end = first + 1;
  for (const v of vertices) {
    if (v < first) first = v;
    else if (v >= end) end = v + 1;
  }
  return { first, end };
}

function joined<T extends Range>(ranges: readonly T[]): (Range & { of: T[] })[] {
  const out: (Range & { of: T[] })[] = [];
  for (const one of [...ranges].sort((a, b) => a.first - b.first)) {
    const last = out[out.length - 1];
    if (last && one.first < last.end) {
      last.end = Math.max(last.end, one.end);
      last.of.push(one);
    } else out.push({ first: one.first, end: one.end, of: [one] });
  }
  return out;
}

function add({ key: { vertices, deltas }, from, to, weight }: Pick<Placed, "key" | "from" | "to" | "weight">, positions: Float32Array, first: number, end: number): void {
  for (let i = from; i < to; i++) {
    const v = vertices[i];
    if (v < first || v >= end) continue;
    const at = (v - first) * 3;
    positions[at] += weight * deltas[i * 3];
    positions[at + 1] += weight * deltas[i * 3 + 1];
    positions[at + 2] += weight * deltas[i * 3 + 2];
  }
}
