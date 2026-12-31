import { ScenaError } from "../contract/error.ts";
import type { Frame } from "../contract/frame.ts";
import { within, type Material, type Shading, type Values } from "../contract/shading.ts";
import type { Gpu } from "../gpu/gpu.ts";
import type { Program } from "../gpu/program.ts";
import { Slots } from "../gpu/slots.ts";
import type { Textures } from "../gpu/textures.ts";
import { vertexOf, WORN } from "../glsl/chunks.ts";
import { layoutOf, wordsOf, write, type Layout, type Words } from "../glsl/layout.ts";
import { colours, fragmentOf, kindsOf, MATERIAL_HEAD, sourcesOf } from "../glsl/surface.ts";
import { BLOCKS, UNITS } from "../glsl/units.ts";
import { withoutComments } from "../glsl/within.ts";
import { SHELL, SHELL_NEEDS } from "../glsl/shell.ts";
import { drawEach, type Item, type Stage } from "./stage.ts";

/**
 * One shading on the GPU: its program, a second one for its outline if it needs it, a slot per material, and its values
 * for the frame.
 */
class Look {
  readonly program: Program;
  readonly line: Program | null;
  private firstFailure: ScenaError | null = null;
  readonly programs: readonly Program[];
  readonly slots: Slots<Material>;
  readonly reaches: boolean;
  readonly depth: boolean;
  readonly detail: boolean;
  readonly closed: boolean;
  /** A newer shading has this name, and this one is used until that one has compiled. */
  replaced = false;
  private readonly whole: { layout: Layout; words: Words; buffer: WebGLBuffer; sent: readonly (Values | undefined)[] | null } | null;

  /** `before` is the shading of the same name that this one replaces, used until this one has compiled. */
  constructor(private readonly gpu: Gpu, readonly shading: Shading, public before: Look | null) {
    const { name, textures, layers } = shading;
    const layout = layoutOf(kindsOf(shading, "values"), MATERIAL_HEAD);
    const wide = layoutOf(kindsOf(shading, "scene"), 0);
    for (const { words } of [layout, wide]) if (words * 4 > gpu.block) throw new ScenaError(`The shading ${name} takes ${words * 4} bytes of values, and ${gpu.block} is the most this GPU reads at once.`, { code: "GPU_LIMIT" });
    const text = withoutComments([shading, ...layers].flatMap(({ surface, shade }) => [surface, shade]).concat(shading.outline).join("\n"));
    this.reaches = /\breaches\b/.test(text);
    this.closed = /\bclosed\b/.test(text);
    this.detail = /\bdetail_behind\b/.test(text);
    this.depth = /\b(?:silhouette|contact_shadow|foreground_at)\b/.test(text);
    const samplers = Object.fromEntries(textures.map((one, at) => [one, UNITS.own + at]));
    this.program = gpu.compile({ name: `The shading ${name}`, vertex: vertexOf(), fragment: fragmentOf(shading, gpu.samples), samplers, parts: sourcesOf(shading) });
    try {
      this.line = !colours(shading) ? null : gpu.compile({ name: `The outline of the shading ${name}`, vertex: LINE, fragment: fragmentOf(shading, gpu.samples, "outline"), samplers, parts: sourcesOf(shading) });
    } catch (error) {
      gpu.drop(this.program);
      throw error;
    }
    this.programs = this.line ? [this.program, this.line] : [this.program];
    this.slots = new Slots(gpu, layout.words, (material, into, from) => {
      // A material made for another shading, or for the replacement that is still compiling, is read as far as it fits.
      const own = material.shading === name && !this.replaced;
      if (own) for (const one of Object.keys(material.textures ?? {})) if (!textures.includes(one)) throw new ScenaError(`The shading ${name} declares no texture ${one}.`, { code: "INVALID_SHADING" });
      const [r, g, b] = material.colour ?? [1, 1, 1];
      into.floats.set([r, g, b, material.opacity ?? 1], from);
      write(layout, material.values, into, from, `The shading ${name}`, !own);
    });
    this.whole = wide.words > 0 ? { layout: wide, words: wordsOf(wide.words), buffer: gpu.gl.createBuffer(), sent: null } : null;
  }

  /** Whether it can draw, its outline too. Throws if it failed to compile. */
  isReady(): boolean {
    const error = this.failure();
    if (error) throw error;
    return hasCompiled(this);
  }

  failure(): ScenaError | null {
    // Surface and outline can fail on different polls. Report the first failure consistently.
    return this.firstFailure ??= this.program.failed ?? this.line?.failed ?? null;
  }

  /** Bind a material's values and textures. Returns which textures exist, as bits of `scena_worn`. */
  wear(textures: Textures, material: Material): number {
    this.slots.bind(BLOCKS.material, material);
    let worn = 0;
    this.shading.textures.forEach((name, at) => {
      if (textures.bind(UNITS.own + at, material.textures?.[name])) worn |= 1 << (WORN.own + at);
      else this.gpu.bind(UNITS.own + at, null);
    });
    return worn;
  }

  /** Upload the frame's values if they are a different object from the last. */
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

  /** Bind the frame's values for the next draws. */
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

type Run = { look: Look; of: Item[] };

/** The shadings, and the pass that draws a frame with them. */
export class Surfaces {
  private readonly looks = new Map<string, Look>();
  private readonly stoodIn = new Set<string>();

  constructor(private readonly gpu: Gpu) {}

  /** Whether a shading that the last frame used a substitute for has now compiled. */
  hasReplacement(): boolean {
    return [...this.stoodIn].some((name) => this.has(name) && hasCompiled(this.look(name)));
  }

  /** Add `shading` by name and start compiling it. A compiled one of that name is used until this one is ready. */
  hold(shading: Shading): void {
    const was = this.looks.get(shading.name);
    const worn = was && hasCompiled(was) ? was : (was?.before ?? null);
    // Created first, so that if it throws nothing has changed.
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

  /** The error of each shading that failed to compile. */
  *failures(): Iterable<ScenaError> {
    for (const look of this.looks.values()) {
      const failed = look.failure();
      if (failed) yield failed;
    }
  }

  /** Whether the shading `name` can draw. Throws if it failed to compile. */
  isReady(name: string): boolean {
    return this.look(name).isReady();
  }

  /** Which of the other passes `frame` reads; null while a shading it uses is still compiling. */
  reads({ frame: { draws, show } }: Pick<Stage, "frame">): { reaches: boolean; closed: boolean; depth: boolean; detail: boolean } | null {
    let [reaches, closed, depth, detail] = [false, false, false, false];
    this.stoodIn.clear();
    for (const { material } of draws) {
      if (material.composite !== undefined && material.composite !== "over") {
        throw new ScenaError("Unknown surface compositing mode.", { code: "INVALID_SHADING" });
      }
      const look = this.worn(material.shading);
      if (!look) return null;
      reaches ||= look.reaches;
      closed ||= look.closed;
      depth ||= look.depth;
      detail ||= look.detail;
    }
    return show === undefined ? { reaches, closed, depth, detail } : { reaches: false, closed: false, depth: false, detail: false };
  }

  /** Upload a frame's materials together. Each sheet replays its own run for depth and colour. */
  prepare({ frame, items }: Stage, sheets: readonly Item[], textures: Textures) {
    const runs = this.runsOf(items);
    const separate = this.runsOf(sheets, "separate");
    const looks = new Set(runs.map((run) => run.look));
    for (const { look } of separate) looks.add(look);
    for (const look of looks) {
      look.slots.send();
      look.light(frame.scene);
    }
    const draw = ({ look, of }: Run) => {
      const { program } = look;
      look.lit();
      drawEach(this.gpu, textures, program, of, ({ draw: { material, tint, shown } }) => {
        const worn = look.wear(textures, material) | (material.composite === "over" ? WORN.over : 0);
        program.vec4("scena_tint", tint ? [...tint.colour, tint.share] : [0, 0, 0, 0]);
        if (!frame.show || shown === undefined || !textures.bind(UNITS.shown, shown)) return worn;
        return worn | WORN.shown | (textures.isSrgb(shown) ? WORN.shownSrgb : 0);
      });
    };
    return {
      ordinary: () => runs.forEach(draw),
      sheets: separate.map((run) => () => draw(run)),
    };
  }

  /**
   * Draw the outline of each item whose shading has a program for it; `each` sets its uniforms. Returns the other
   * items.
   */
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

  /** Call after a frame: frees the materials it did not use, and replaced shadings whose replacement has compiled. */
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

  /** Group ordinary draws by shading. Each sheet needs a separate depth pass. */
  private runsOf(items: readonly Item[], mode: "group" | "separate" = "group"): Run[] {
    const runs: Run[] = [];
    for (const item of items) {
      const look = this.worn(item.draw.material.shading);
      if (!look) continue;
      look.slots.want(item.draw.material);
      const last = runs[runs.length - 1];
      if (mode === "group" && last?.look === look) last.of.push(item);
      else runs.push({ look, of: [item] });
    }
    return runs;
  }

  /**
   * The shading to use for a draw that asks for `name`: that one, the one it replaces, or the one its `until` names.
   */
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
    if (!look) throw new ScenaError(`The viewer has no shading named ${name}: add it with viewer.shading first.`, { code: "INVALID_SHADING" });
    return look;
  }
}

function hasCompiled(look: Look): boolean {
  return look.programs.every(({ ready }) => ready);
}
