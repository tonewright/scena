/** Draws on demand, at most once an animation frame, however often it is asked. */
export class Loop {
  private asked = 0;
  private readonly steps = new Set<(now: number) => void>();
  private readonly timers = new Set<ReturnType<typeof setInterval>>();

  constructor(private readonly draw: (now: number) => void) {}

  /** Draw on the next animation frame. */
  ask(): void {
    if (this.asked === 0) this.asked = requestAnimationFrame((now) => this.run(now));
  }

  /** Draw now and once each `ms` after, whatever the screen's rate, `step` run before each, until the stop it answers is called. */
  every(ms: number, step: (now: number) => void): () => void {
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

  stop(): void {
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
      // After the steps: a draw one of them asks for is this one.
      this.asked = 0;
    }
    this.draw(now);
  }
}
