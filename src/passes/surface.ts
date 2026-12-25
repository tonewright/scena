import { ScenaError } from "../contract/error.ts";
import type { Frame } from "../contract/frame.ts";
import { within, type Material, type Shading, type Values } from "../contract/shading.ts";
import type { Gpu } from "../gpu/gpu.ts";
import { areAllReady, type Program } from "../gpu/program.ts";
import { Slots } from "../gpu/slots.ts";
import type { Textures } from "../gpu/textures.ts";
import { vertexOf, WORN } from "../glsl/chunks.ts";
import { layoutOf, wordsOf, write, type Layout, type Words } from "../glsl/layout.ts";
import { colours, fragmentOf, kindsOf, MATERIAL_HEAD, sourcesOf } from "../glsl/surface.ts";
import { BLOCKS, UNITS } from "../glsl/units.ts";
import { SHELL, SHELL_NEEDS } from "../glsl/shell.ts";
import { drawEach, type Item, type Stage } from "./stage.ts";

/** One shading on the GPU: its program, that of its line where it needs one, a slot a material that wears it, and its values for the frame. */
class Look {
  readonly program: Program;
  readonly line: Program | null;
  readonly programs: readonly Program[];
  readonly slots: Slots<Material>;
  readonly reaches: boolean;
  readonly closed: boolean;
  /** Another of its name is held, and this one is worn until that one is ready. */
  replaced = false;
  private readonly whole: { layout: Layout; words: Words; buffer: WebGLBuffer; sent: readonly (Values | undefined)[] | null } | null;

  /** `before` is the shading of the same name it takes the place of, worn until this one is ready. */
  constructor(private readonly gpu: Gpu, readonly shading: Shading, public before: Look | null) {
    const { name, textures, layers } = shading;
    const layout = layoutOf(kindsOf(shading, "values"), MATERIAL_HEAD);
    const wide = layoutOf(kindsOf(shading, "scene"), 0);
    for (const { words } of [layout, wide]) if (words * 4 > gpu.block) throw new ScenaError(`The shading ${name} takes ${words * 4} bytes of values, and ${gpu.block} is the most this GPU reads at once.`);
    const text = [shading, ...layers].flatMap(({ surface, shade }) => [surface, shade]).concat(shading.outline).join("\n");
    this.reaches = /\breaches\s*\(/.test(text);
    this.closed = /\bclosed\s*\(/.test(text);
    const samplers = Object.fromEntries(textures.map((one, at) => [one, UNITS.own + at]));
    this.program = gpu.compile({ name: `The shading ${name}`, vertex: vertexOf(), fragment: fragmentOf(shading), samplers, parts: sourcesOf(shading) });
    this.line = !colours(shading) ? null : gpu.compile({ name: `The outline of the shading ${name}`, vertex: LINE, fragment: fragmentOf(shading, "outline"), samplers, parts: sourcesOf(shading) });
    this.programs = this.line ? [this.program, this.line] : [this.program];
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

  /** Whether it can draw, its line too; throws why where it never will. */
  isReady(): boolean {
    return areAllReady(this.programs);
  }

  /** Bind a material's values and textures; which of its textures are held, as `scena_worn` has them. */
  wear(textures: Textures, material: Material): number {
    this.slots.bind(BLOCKS.material, material);
    let worn = 0;
    this.shading.textures.forEach((name, at) => {
      if (textures.bind(UNITS.own + at, material.textures?.[name])) worn |= 1 << (WORN.own + at);
      else this.gpu.bind(UNITS.own + at, null);
    });
    return worn;
  }

  /** Send the frame's values where they are others than the last. */
  light(scene: Frame["scene"]): void {
    if (!this.whole) return;
    const { gl } = this.gpu;
    const { layout, words, buffer } = this.whole;
    const { look, layers } = this.shading;
    const given = [scene?.[look], ...layers.map(({ name }) => scene?.[name])];
    if (!given.every((values, at) => this.whole?.sent?.[at] === values) || !this.whole.sent) {
      words.floats.fill(0);
      given.forEach((values, at) => {
        const own = at === 0 ? values : values && Object.fromEntries(Object.entries(values).map(([name, value]) => [within(layers[at - 1], name), value]));
        write(layout, own, words, 0, `The shading ${this.shading.name}`, this.replaced);
      });
      gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
      gl.bufferData(gl.UNIFORM_BUFFER, words.floats, gl.DYNAMIC_DRAW);
      this.whole.sent = given;
    }
  }

  /** Point what is drawn next at the frame's values. */
  lit(): void {
    if (this.whole) this.gpu.gl.bindBufferBase(this.gpu.gl.UNIFORM_BUFFER, BLOCKS.scene, this.whole.buffer);
  }

  dispose(): void {
    this.before?.dispose();
    for (const program of this.programs) this.gpu.drop(program);
    this.slots.dispose();
    if (this.whole) this.gpu.gl.deleteBuffer(this.whole.buffer);
  }
}

const LINE = vertexOf(SHELL, SHELL_NEEDS);

/** The shadings held, and the pass that draws a frame in them. */
export class Surfaces {
  private readonly looks = new Map<string, Look>();
  private readonly stoodIn = new Set<string>();

  constructor(private readonly gpu: Gpu) {}

  /** Whether a shading the last frame was drawn without, in what stands in for it, can draw by now. */
  hasHeir(): boolean {
    return [...this.stoodIn].some((name) => this.has(name) && hasCompiled(this.look(name)));
  }

  /** Hold `shading` by its name and start it compiling. One of that name goes on being worn until this one is ready. */
  hold(shading: Shading): void {
    const was = this.looks.get(shading.name);
    const worn = was && hasCompiled(was) ? was : (was?.before ?? null);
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
    for (const { programs } of this.looks.values()) {
      // The first alone, as both programs read the same text.
      const failed = programs.find((one) => one.failed)?.failed;
      if (failed) yield failed;
    }
  }

  /** Whether the shading `name` can draw; throws why where it does not compile. */
  isReady(name: string): boolean {
    return this.look(name).isReady();
  }

  /** What `frame` asks of the other passes; null while a shading it wears is still compiling. */
  reads({ frame: { draws, show } }: Pick<Stage, "frame">): { reaches: boolean; closed: boolean } | null {
    let [reaches, closed] = [false, false];
    this.stoodIn.clear();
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
    for (const look of new Set(runs.map((run) => run.look))) {
      look.slots.send();
      look.light(frame.scene);
    }
    for (const { look, of } of runs) {
      const { program } = look;
      look.lit();
      drawEach(this.gpu, textures, program, of, ({ draw: { material, tint, shown } }) => {
        const worn = look.wear(textures, material);
        program.vec4("scena_tint", tint ? [...tint.colour, tint.share] : [0, 0, 0, 0]);
        if (!frame.show || shown === undefined || !textures.bind(UNITS.shown, shown)) return worn;
        return worn | WORN.shown | (textures.isSrgb(shown) ? WORN.shownSrgb : 0);
      });
    }
  }

  /** The line of each of `items` whose shading has a program for it, for `each` to set. Answers the rest. */
  outline(items: readonly Item[], textures: Textures, each: (program: Program, item: Item) => void): readonly Item[] {
    if (![...this.looks.values()].some((look) => look.line ?? look.before?.line)) return items;
    const plain: Item[] = [];
    for (const { look, of } of this.runsOf(items)) {
      const { line } = look;
      if (!line) {
        plain.push(...of);
        continue;
      }
      look.lit();
      drawEach(this.gpu, textures, line, of, (item) => {
        each(line, item);
        return look.wear(textures, item.draw.material);
      });
    }
    return plain;
  }

  /** A frame is drawn: let go of the materials it did not wear, and of what was worn until an heir was ready. */
  sweep(): void {
    for (const look of this.looks.values()) {
      for (const one of [look, look.before]) one?.slots.sweep();
      if (look.before && hasCompiled(look)) {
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
    if (hasCompiled(look)) return look;
    this.stoodIn.add(name);
    if (look.before) return look.before;
    look.isReady();
    const { until } = look.shading;
    return until === null || asked.includes(until) || !this.has(until) ? null : this.worn(until, [...asked, name]);
  }

  private look(name: string): Look {
    const look = this.looks.get(name);
    if (!look) throw new ScenaError(`No shading is held as ${name}: hand it to the viewer first.`);
    return look;
  }
}

function hasCompiled(look: Look): boolean {
  return look.programs.every(({ ready }) => ready);
}
