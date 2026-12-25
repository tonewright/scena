import { ScenaError } from "../contract/error.ts";
import type { Material, Shading, Values } from "../contract/shading.ts";
import type { Gpu } from "../gpu/gpu.ts";
import type { Program } from "../gpu/program.ts";
import { Slots } from "../gpu/slots.ts";
import type { Textures } from "../gpu/textures.ts";
import { vertexOf, WORN } from "../glsl/chunks.ts";
import { layoutOf, wordsOf, write, type Layout, type Words } from "../glsl/layout.ts";
import { fragmentOf, MATERIAL_HEAD, SOURCES } from "../glsl/surface.ts";
import { BLOCKS, UNITS } from "../glsl/units.ts";
import { drawEach, type Item, type Stage } from "./stage.ts";

/** One shading on the GPU: its program, a slot a material that wears it, and its values for the frame. */
class Look {
  readonly program: Program;
  readonly slots: Slots<Material>;
  readonly reaches: boolean;
  readonly closed: boolean;
  /** Another of its name is held, and this one is worn until that one is ready. */
  replaced = false;
  private readonly whole: { layout: Layout; words: Words; buffer: WebGLBuffer; sent: Values | null | undefined } | null;

  /** `before` is the shading of the same name it takes the place of, worn until this one is ready. */
  constructor(private readonly gpu: Gpu, readonly shading: Shading, public before: Look | null) {
    const { name, textures, values, scene, surface, shade } = shading;
    const layout = layoutOf(values, MATERIAL_HEAD);
    const wide = layoutOf(scene, 0);
    for (const { words } of [layout, wide]) if (words * 4 > gpu.block) throw new ScenaError(`The shading ${name} takes ${words * 4} bytes of values, and ${gpu.block} is the most this GPU reads at once.`);
    const text = `${surface ?? ""}\n${shade}`;
    this.reaches = /\breaches\s*\(/.test(text);
    this.closed = /\bclosed\s*\(/.test(text);
    this.program = gpu.compile({
      name: `The shading ${name}`,
      vertex: vertexOf(),
      fragment: fragmentOf(shading),
      samplers: Object.fromEntries(textures.map((one, at) => [one, UNITS.own + at])),
      parts: SOURCES,
    });
    this.slots = new Slots(gpu, layout.words, (material, into, from) => {
      // One made for another shading, or for the heir this one is worn in place of, is read as far as it fits.
      const own = material.shading === name && !this.replaced;
      if (own) for (const one of Object.keys(material.textures ?? {})) if (!textures.includes(one)) throw new ScenaError(`The shading ${name} declares no texture ${one}.`);
      const [r, g, b] = material.colour ?? [1, 1, 1];
      into.floats.set([r, g, b, material.opacity ?? 1], from);
      write(layout, material.values, into, from, `The shading ${name}`, !own);
    });
    this.whole = wide.words > 0 ? { layout: wide, words: wordsOf(wide.words), buffer: gpu.gl.createBuffer(), sent: null } : null;
  }

  /** Send the frame's values where they are others than the last, and point the program at them. */
  light(values: Values | undefined): void {
    if (!this.whole) return;
    const { gl } = this.gpu;
    const { layout, words, buffer } = this.whole;
    if (values !== this.whole.sent) {
      words.floats.fill(0);
      write(layout, values, words, 0, `The shading ${this.shading.name}`, this.replaced);
      gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
      gl.bufferData(gl.UNIFORM_BUFFER, words.floats, gl.DYNAMIC_DRAW);
      this.whole.sent = values;
    }
    gl.bindBufferBase(gl.UNIFORM_BUFFER, BLOCKS.scene, buffer);
  }

  dispose(): void {
    this.before?.dispose();
    this.gpu.drop(this.program);
    this.slots.dispose();
    if (this.whole) this.gpu.gl.deleteBuffer(this.whole.buffer);
  }
}

/** The shadings held, and the pass that draws a frame in them. */
export class Surfaces {
  private readonly looks = new Map<string, Look>();

  constructor(private readonly gpu: Gpu) {}

  /** Hold `shading` by its name and start it compiling. One of that name goes on being worn until this one is ready. */
  hold(shading: Shading): void {
    const was = this.looks.get(shading.name);
    const worn = was?.program.ready ? was : (was?.before ?? null);
    // Made first: one that is refused leaves what was held as it was.
    const next = new Look(this.gpu, shading, worn);
    if (was && was !== worn) {
      was.before = null;
      was.dispose();
    }
    if (worn?.before) {
      worn.before.dispose();
      worn.before = null;
    }
    if (worn) worn.replaced = true;
    this.looks.set(shading.name, next);
  }

  has(name: string): boolean {
    return this.looks.has(name);
  }

  /** Why each shading that never will draw does not. */
  *failures(): Iterable<ScenaError> {
    for (const { program } of this.looks.values()) if (program.failed) yield program.failed;
  }

  /** Whether the shading `name` can draw; throws why where it does not compile. */
  isReady(name: string): boolean {
    const { program } = this.look(name);
    if (program.failed) throw program.failed;
    return program.ready;
  }

  /** What `frame` asks of the other passes; null while a shading it wears is still compiling. */
  reads({ frame: { draws, show } }: Pick<Stage, "frame">): { reaches: boolean; closed: boolean } | null {
    let [reaches, closed] = [false, false];
    for (const { material } of draws) {
      const look = this.worn(material.shading);
      if (!look) return null;
      reaches ||= look.reaches;
      closed ||= look.closed;
    }
    return show === undefined ? { reaches, closed } : { reaches: false, closed: false };
  }

  draw({ frame, items }: Stage, textures: Textures): void {
    const runs = this.runsOf(items);
    for (const look of new Set(runs.map((run) => run.look))) look.slots.send();
    for (const { look, of } of runs) {
      const { program, slots, shading } = look;
      look.light(frame.scene?.[shading.name]);
      drawEach(this.gpu, textures, program, of, ({ draw: { material, tint, shown } }) => {
        slots.bind(BLOCKS.material, material);
        program.vec4("scena_tint", tint ? [...tint.colour, tint.share] : [0, 0, 0, 0]);
        let worn = 0;
        shading.textures.forEach((name, at) => {
          if (textures.bind(UNITS.own + at, material.textures?.[name])) worn |= 1 << (WORN.own + at);
          else this.gpu.bind(UNITS.own + at, null);
        });
        if (frame.show && shown !== undefined && textures.bind(UNITS.shown, shown)) worn |= WORN.shown | (textures.isSrgb(shown) ? WORN.shownSrgb : 0);
        return worn;
      });
    }
    for (const look of this.looks.values()) {
      for (const one of [look, look.before]) one?.slots.sweep();
      if (look.program.ready && look.before) {
        look.before.dispose();
        look.before = null;
      }
    }
  }

  dispose(): void {
    for (const look of this.looks.values()) look.dispose();
    this.looks.clear();
  }

  /** The draws in order, cut where the shading changes, each one's material in its slot. */
  private runsOf(items: readonly Item[]): { look: Look; of: Item[] }[] {
    const runs: { look: Look; of: Item[] }[] = [];
    for (const item of items) {
      const look = this.worn(item.draw.material.shading);
      if (!look) continue;
      look.slots.want(item.draw.material);
      const last = runs[runs.length - 1];
      if (last?.look === look) last.of.push(item);
      else runs.push({ look, of: [item] });
    }
    return runs;
  }

  /** What a draw that asks for `name` wears now: it, what it replaced, or what it said to wear until it is ready. */
  private worn(name: string, asked: readonly string[] = []): Look | null {
    const look = this.look(name);
    if (look.program.ready) return look;
    if (look.before) return look.before;
    if (look.program.failed) throw look.program.failed;
    const { until } = look.shading;
    return until === null || asked.includes(until) ? null : this.worn(until, [...asked, name]);
  }

  private look(name: string): Look {
    const look = this.looks.get(name);
    if (!look) throw new ScenaError(`No shading is held as ${name}: hand it to the viewer first.`);
    return look;
  }
}
