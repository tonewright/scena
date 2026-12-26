/** A cache keyed by object identity. An entry is kept as long as frames keep using it. */
export class Kept<K extends object, V> {
  private readonly held = new Map<K, { value: V; at: number }>();
  private now = 0;

  constructor(private readonly make: (key: K) => V, private readonly drop: (value: V) => void) {}

  get(key: K): V {
    let one = this.held.get(key);
    if (!one) this.held.set(key, (one = { value: this.make(key), at: this.now }));
    one.at = this.now;
    return one.value;
  }

  /** Call after a frame: removes the entries that frame did not use. */
  sweep(): void {
    for (const [key, one] of this.held) {
      if (one.at === this.now) continue;
      this.held.delete(key);
      this.drop(one.value);
    }
    this.now++;
  }

  clear(): void {
    for (const one of this.held.values()) this.drop(one.value);
    this.held.clear();
  }
}
