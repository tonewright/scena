import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { open, type Opened } from "../browser.ts";
import type { Told } from "./page.ts";

/** Every picture, with its width and height. */
const PICTURES: Readonly<Record<string, readonly [number, number]>> = {
  "silhouette and contact": [320, 280],
  "foreground detail": [360, 280],
  "soft lines": [320, 280],
  "three looks": [640, 300],
  "layers and their lines": [560, 180],
  "coverage": [420, 200],
  "spaces and normal maps": [480, 160],
  "posed and reshaped": [300, 260],
  "finished": [300, 260],
  "overlays and highlight": [300, 260],
  "unlit": [300, 260],
  "one channel": [300, 260],
  "a sheet flat": [200, 160],
  "a sheet from far": [200, 160],
  "a sheet near, painted and marked": [240, 160],
};
const BLESS = import.meta.env.MODE === "bless";

const folder = (name: string) => fileURLToPath(new URL(`./${name}/`, import.meta.url));

let opened: Opened;

beforeAll(async () => {
  rmSync(folder("told"), { recursive: true, force: true });
  opened = await open("tests/pictures", "draw");
}, 60_000);

afterAll(() => opened?.close(), 60_000);

describe("a scene drawn in software", () => {
  it.each(Object.entries(PICTURES))("%s", async (name, [width, height]) => {
    const { page, said } = opened;
    said.length = 0;
    const told: Told = await page.evaluate(([one, w, h]) => window.draw(one, w, h), [name, width, height] as const);
    const now = new PNG({ width: told.width, height: told.height });
    now.data = Buffer.from(told.data, "base64");
    expect(said).toEqual([]);

    const file = `${name.replaceAll(/[ ,]+/g, "-")}.png`;
    if (BLESS) {
      mkdirSync(folder("kept"), { recursive: true });
      writeFileSync(folder("kept") + file, PNG.sync.write(now));
      return;
    }
    const kept = existsSync(folder("kept") + file) ? PNG.sync.read(readFileSync(folder("kept") + file)) : null;
    const off = kept && kept.data.length === now.data.length ? apart(kept.data, now.data) : Infinity;
    if (off > 0) {
      mkdirSync(folder("told"), { recursive: true });
      writeFileSync(folder("told") + file, PNG.sync.write(now));
    }
    expect(off, `pixels of ${file} that differ from the kept picture; the new one is in tests/pictures/told`).toBe(0);
  }, 60_000);
});

/** How many pixels differ. */
function apart(a: Uint8Array, b: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) count++;
  return count;
}
