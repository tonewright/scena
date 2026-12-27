/** Draws on demand, at most once per animation frame. */
export class Loop {
  private asked = 0;
  private stopped = false;
  private readonly steps = new Set<(now: number) => void>();
  private readonly timers = new Set<ReturnType<typeof setInterval>>();

  constructor(private readonly draw: (now: number) => void) {}

  /** Draw on the next animation frame. */
  ask(): void {
    if (this.asked === 0 && !this.stopped) this.asked = requestAnimationFrame((now) => this.run(now));
  }

  /**
   * Draw on the next animation frame and then every `ms`, whatever the screen's refresh rate, calling `step` before
   * each. Returns a function that stops it.
   */
  every(ms: number, step: (now: number) => void): () => void {
    if (this.stopped) return () => {};
    const due = () => {
      this.steps.add(step);
      this.ask();
    };
    const timer = setInterval(due, ms);
    this.timers.add(timer);
    due();
    return () => {
      clearInterval(timer);
      this.timers.delete(timer);
      this.steps.delete(step);
    };
  }

  /** Draw nothing from now on. */
  stop(): void {
    this.stopped = true;
    cancelAnimationFrame(this.asked);
    this.asked = 0;
    for (const timer of this.timers) clearInterval(timer);
    this.timers.clear();
    this.steps.clear();
  }

  private run(now: number): void {
    const steps = [...this.steps];
    this.steps.clear();
    try {
      for (const step of steps) step(now);
    } finally {
      // Cleared after the steps, so that a draw one of them asks for is this one.
      this.asked = 0;
    }
    this.draw(now);
  }
}
