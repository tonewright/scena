import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { open, type Opened } from "../browser.ts";
import type { Trials } from "./page.ts";

let opened: Opened;

beforeAll(async () => {
  opened = await open("tests/viewer", "trials");
}, 60_000);
beforeEach(() => void (opened.said.length = 0));
afterAll(() => opened?.close(), 60_000);

/** Run a trial in the page and answer what it answers. */
async function tried<K extends keyof Trials>(name: K): Promise<Awaited<ReturnType<Trials[K]>>> {
  return (await opened.page.evaluate((one) => window.trials[one as "picks"](), name as string)) as never;
}

describe("a viewer", { timeout: 60_000 }, () => {
  it("answers which draw is under a point, and where a point and a ray through it are", async () => {
    const { answers, sides, off, box, none } = await tried("picks");
    expect(answers).toEqual([7, 70000, null]);
    expect(sides).toBe(true);
    expect(off).toBeLessThan(1e-3);
    expect([box!.min[0], box!.max[0], box!.max[2]].map((n) => Math.round(n * 10) / 10)).toEqual([-1.8, 1.8, 5.8]);
    expect(none).toBeNull();
    expect(opened.said).toEqual([]);
  });

  it("draws again only what changed", async () => {
    const { same, lit, turned, reshaped, bare } = await tried("work");
    // Two draws in their shading and two lines round them: the shadow, relief and the rest stand.
    expect(same.drawElements).toBe(4);
    expect(same.bufferData + same.texSubImage2D).toBe(0);
    expect(same.bufferSubData).toBe(1);
    expect(lit.drawElements).toBe(4);
    expect(turned.drawElements).toBe(8);
    expect(turned.bufferSubData).toBe(1);
    expect(reshaped).toMatchObject({ drawElements: 8, bufferSubData: 2 });
    expect(bare.drawElements).toBe(2);
  });

  it("wears a shading until the one that replaces it is ready, and through one that never is", async () => {
    const { first, kept, second, why, after } = await tried("replaced");
    expect([first, kept, second, after]).toEqual([[255, 0, 0, 255], true, [0, 255, 0, 255], [0, 255, 0, 255]]);
    expect(why).toMatch(/^ScenaError: The shading look does not compile\.\nERROR: shade, line 1:.*nothing/);
  });

  it("joins a look and a layer that call everything alike, and names the layer that does not compile by its own line", async () => {
    const { drawn, why } = await tried("joined");
    expect(drawn).toEqual([255, 255, 0, 255]);
    expect(why).toMatch(/^The shading look\+broken does not compile\.\nERROR: broken's shade, line 2:.*nothing/);
  });

  it("draws in the shading named meanwhile while one compiles, and unasked in that one once it has", async () => {
    expect(await tried("until")).toEqual({ drawn: true, then: [255, 255, 0, 255] });
  });

  it("leaves a texture's bytes to the caller while what folds it compiles", async () => {
    expect(await tried("handedBack")).toEqual([0, 255, 0, 255]);
  });

  it("gives the page half a white part as bright as half its light", async () => {
    const [red, , , alpha] = await tried("veiled");
    expect(Math.abs((red * alpha) / 255 - 188)).toBeLessThanOrEqual(1);
  });

  it("refuses what it cannot draw by its name, and leaves out a mesh it does not hold", async () => {
    expect(await tried("refused")).toEqual({
      unknown: "No shading is held as nobody: hand it to the viewer first.",
      value: "The shading plain declares no value shine.",
      uneven: "The mesh bad has 45 vertices and 3 numbers of uvs, 2 a vertex.",
      texture: "The texture bad is 4 by 4 in rgba8: 64 bytes, and 8 were given.",
      outside: "2 by 1 texels at 1, 0 are not all in dot, or are not all given.",
      narrow: "The texture bad is 6 by 4 in bc7, and WebGL takes blocks of 4 by 4 only whole: hand it over as rgba8.",
      levels: "The texture bad says it has 9 levels, and 3 is the most at its size.",
      key: "The key far moves vertex 9999, and the mesh left has 561.",
      wide: expect.stringMatching(/^The shading wide takes 67216 bytes of values/),
      absent: "it was taken",
    });
  });

  it("goes on drawing what is worn while an heir that declares more compiles, and draws the heir by itself", async () => {
    expect(await tried("grown")).toEqual({ meanwhile: [255, 0, 0, 255], then: [0, 0, 255, 255] });
  });

  it("draws the next frame as if new after one that threw, after keys were taken off, and after a refused shading", async () => {
    expect(await tried("unharmed")).toEqual({ thrown: "The shading plain declares no value shine.", afterThrow: 0, afterKeys: 0, wide: expect.stringContaining("bytes of values"), afterWide: 0 });
  });

  it("draws what it owes a canvas hidden meanwhile, and does not grow one no CSS sizes", async () => {
    const { hidden, shown, first, later } = await tried("sized");
    expect(hidden).toBe(false);
    expect(shown).toBe(true);
    expect(later).toEqual(first);
  });

  it("tells what a frame names and nobody handed over, and answers nobody once let go of", async () => {
    expect(await tried("absent")).toEqual({ missing: { meshes: ["nobody"], textures: ["bark"], shadings: ["moss"] }, ready: "The viewer was let go of.", capture: null });
  });

  it("comes back after the GPU let go of it, its shadings kept", async () => {
    const { before, during, after } = await tried("lost");
    expect(during).toBe(false);
    expect(after).toEqual(before);
  });

  it("follows its canvas's size, and draws once a frame however often it is asked", async () => {
    expect(await tried("resized")).toEqual({ before: [200, 160], after: [300, 160], times: 1 });
  });
});
