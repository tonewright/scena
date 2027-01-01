/** Calls `then` once a viewer has not been busy for `ms`, and at once when the page is hidden. */
export class Idle {
  private last = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly hidden = () => {
    if (globalThis.document?.hidden && this.timer !== null) this.end();
  };

  constructor(private readonly ms: number, private readonly then: () => void) {
    globalThis.document?.addEventListener("visibilitychange", this.hidden);
  }

  /** Call before each draw and after each change. */
  busy(): void {
    this.last = performance.now();
    this.timer ??= setTimeout(() => this.look(), globalThis.document?.hidden ? 0 : this.ms);
  }

  dispose(): void {
    globalThis.document?.removeEventListener("visibilitychange", this.hidden);
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private look(): void {
    const left = this.last + this.ms - performance.now();
    if (left > 0 && !globalThis.document?.hidden) this.timer = setTimeout(() => this.look(), left);
    else this.end();
  }

  private end(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.then();
  }
}
