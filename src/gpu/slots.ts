import { wordsOf, type Words } from "../glsl/layout.ts";
import type { Gpu } from "./gpu.ts";
import { Kept } from "./kept.ts";

/**
 * One uniform buffer divided into equal slots, one per material. A material is written once, when it is first used, and
 * all slots written for a frame are uploaded together.
 */
export class Slots<K extends object> {
  private readonly step: number;
  private words: Words;
  private buffer: WebGLBuffer;
  private room = 16;
  private used = 0;
  private readonly free: number[] = [];
  private stale: [number, number] | null = null;
  private readonly worn: Kept<K, number>;

  /** Slots of `size` words. `fill` writes one at the word offset it is given. */
  constructor(private readonly gpu: Gpu, private readonly size: number, fill: (key: K, into: Words, from: number) => void) {
    this.step = (Math.ceil((size * 4) / gpu.alignment) * gpu.alignment) / 4;
    this.words = wordsOf(this.step * this.room);
    this.buffer = this.sized();
    this.worn = new Kept((key) => {
      const slot = this.free.pop() ?? this.next();
      this.words.floats.fill(0, slot * this.step, (slot + 1) * this.step);
      try {
        fill(key, this.words, slot * this.step);
      } catch (why) {
        this.free.push(slot);
        throw why;
      }
      this.stale = this.stale ? [Math.min(this.stale[0], slot), Math.max(this.stale[1], slot + 1)] : [slot, slot + 1];
      return slot;
    }, (slot) => this.free.push(slot));
  }

  /** Make sure `key` has a slot, before anything is drawn with it. */
  want(key: K): void {
    this.worn.get(key);
  }

  /** Upload what was written since the last call. */
  send(): void {
    if (!this.stale) return;
    const { gl } = this.gpu;
    const [from, to] = this.stale;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.buffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, from * this.step * 4, this.words.floats, from * this.step, (to - from) * this.step);
    this.stale = null;
  }

  /** Bind the block `at` to the slot of `key`. */
  bind(at: number, key: K): void {
    const { gl } = this.gpu;
    gl.bindBufferRange(gl.UNIFORM_BUFFER, at, this.buffer, this.worn.get(key) * this.step * 4, this.size * 4);
  }

  sweep(): void {
    this.worn.sweep();
  }

  dispose(): void {
    this.gpu.gl.deleteBuffer(this.buffer);
  }

  private next(): number {
    if (this.used === this.room) {
      const was = this.words;
      this.room *= 2;
      this.words = wordsOf(this.step * this.room);
      this.words.floats.set(was.floats);
      this.gpu.gl.deleteBuffer(this.buffer);
      this.buffer = this.sized();
      this.stale = [0, this.used];
    }
    return this.used++;
  }

  private sized(): WebGLBuffer {
    const { gl } = this.gpu;
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
    gl.bufferData(gl.UNIFORM_BUFFER, this.step * this.room * 4, gl.DYNAMIC_DRAW);
    return buffer;
  }
}
