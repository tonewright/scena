import { ScenaError } from "../contract/error.ts";
import type { Key, KeyRun } from "../contract/mesh.ts";

/** How a mesh faces: its normals and its tangents, four signed bytes a vertex each. */
export type Facing = { readonly normals: Int8Array; readonly tangents: Int8Array };

/** A run of vertices to send again, from `first`, and how they face where a key turns them. */
export type Laid = { readonly first: number; readonly positions: Float32Array; readonly facing?: Facing };

type Range = { first: number; end: number };
type Run = Range & { from: number; to: number };
/** A stretch of vertices no key reaches out of, and the runs that move it, in the keys' order. */
type Stretch = Range & { readonly positions: Float32Array; readonly runs: Placed[] };
type Placed = Run & { readonly key: Key; readonly order: number; weight: number; changed: boolean };

// A run is an upload of its own: worth one to leave out this many vertices, 12 KB of them.
const APART = 1024;
// No run is longer, so that writing part of a long key leaves the rest of it.
const LONGEST = 8192;

/** `positions` with each of `keys` added at its weight: where a mesh's vertices lie once a frame's `morphs` have moved them. */
export function reshaped(positions: Float32Array, keys: readonly Key[], weights: ReadonlyMap<string, number>): Float32Array {
  const out = positions.slice();
  for (const key of keys) {
    const weight = weights.get(key.name) ?? 0;
    if (weight !== 0) add({ key, from: 0, to: key.vertices.length, weight }, out, 0, out.length / 3);
  }
  return out;
}

/** A mesh's shape keys over its rest positions, laid again only where a weight or a key's own moves changed. */
export class Shape {
  private readonly keys: readonly Key[];
  private readonly stretches: Stretch[];

  /** Copies the keys, as they are written again here; `rest` and `faces` stay as they are. */
  constructor(private readonly rest: Float32Array, private readonly faces: Facing, keys: readonly Key[]) {
    this.keys = keys.map(({ name, vertices, deltas, facing }) => ({ name, vertices: vertices.slice(), deltas: deltas.slice(), facing: facing?.slice() }));
    const moving = this.keys.flatMap((key, order) => (key.vertices.length > 0 ? runsOf(key.vertices).map((run) => ({ key, order, weight: 0, changed: false, ...run })) : []));
    this.stretches = joined(moving).map(({ first, end, of }) => ({ first, end, positions: new Float32Array((end - first) * 3), runs: of.sort((a, b) => a.order - b.order) }));
  }

  /** What to send for `weights`, every key added at its weight over the rest; nothing where nothing moved. */
  at(weights: ReadonlyMap<string, number>): Laid[] {
    return this.stretches.flatMap((stretch) => {
      let some = false;
      for (const run of stretch.runs) {
        const next = weights.get(run.key.name) ?? 0;
        run.changed = next !== run.weight;
        run.weight = next;
        some ||= run.changed;
      }
      return some ? joined(stretch.runs.filter((run) => run.changed)).map((range) => this.laid(stretch, range)) : [];
    });
  }

  /** Write a run of the key `name` again: the next ask lays what it reaches. */
  write(name: string, { from, deltas, facing }: KeyRun): void {
    const named = this.keys.filter((key) => key.name === name);
    if (named.length !== 1) throw new ScenaError(`${named.length === 0 ? "No key is" : "Several keys are"} named ${name}.`);
    const [key] = named;
    const to = from + deltas.length / 3;
    if (from < 0 || to > key.vertices.length) throw new ScenaError(`The key ${name} has ${key.vertices.length} moves, and ${from} to ${to} was written.`);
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

  /** Where the last key to turn each vertex turns it: from the last back, so that none is written twice. */
  private facing(runs: readonly Placed[], first: number, end: number): Facing {
    const normals = this.faces.normals.slice(first * 4, end * 4);
    const tangents = this.faces.tangents.slice(first * 4, end * 4);
    // Four bytes as one number, as each vertex's are written whole.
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

/** The same bytes four at a time; they begin a buffer of their own. */
function wide({ buffer, byteOffset, length }: Int8Array): Int32Array {
  return new Int32Array(buffer, byteOffset, length >> 2);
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
