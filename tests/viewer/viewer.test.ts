import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { open, type Opened } from "../browser.ts";
import type { Trials } from "./page.ts";

const GREEN = [0, 255, 0, 255];

let opened: Opened;

beforeAll(async () => {
  opened = await open("tests/viewer", "trials");
}, 60_000);
beforeEach(() => void (opened.said.length = 0));
afterAll(() => opened?.close(), 60_000);

/** Run a trial in the page and return its result. */
async function tried<K extends keyof Trials>(name: K): Promise<Awaited<ReturnType<Trials[K]>>> {
  return (await opened.page.evaluate((one) => window.trials[one as "picks"](), name as string)) as never;
}

describe("a viewer", { timeout: 60_000 }, () => {
  it("matches worker pixels and picking through a temporary capture and resize", async () => {
    expect(await tried("workerFrames")).toEqual({
      available: true, same: true, picked: 7, empty: null, width: 250, failures: [],
      source: true, placed: true, announcements: 0, paused: 250,
    });
  });

  it("resumes a suspended offscreen draw at the same buffer size", async () => {
    expect(await tried("resumeOffscreen")).toEqual({ hidden: 0, count: 1 });
  });

  it("rejects pending worker reads with typed failure and disposal codes", async () => {
    expect(await tried("workerFailures")).toEqual({ failed: "INVALID_MESH", cancelled: "DISPOSED", codes: ["INVALID_MESH"] });
  });

  it("smooths partial coverage at fractional scales without expanding the silhouette", async () => {
    for (const { scale, shape, intact, behind, raw, smooth } of await tried("fractionalCoverage")) {
      expect(shape).toBe(true);
      expect(intact).toBe(true);
      expect(raw.span).toBeGreaterThan(behind ? 5 : 30);
      expect(Math.abs(raw.mean - smooth.mean)).toBeLessThan(2);
      if (scale === 2) expect(smooth).toEqual(raw);
      else expect(smooth.span).toBeLessThan(3);
    }
  });

  it("softens isolated steps but preserves a one-pixel straight line, coverage and inspection", async () => {
    const { peak, reduced, line, diagonal, beside, softened, coverage, inspection, bounded } = await tried("edgeFilter");
    expect(peak).toBe(255);
    expect(reduced).toBeLessThan(225);
    expect(line).toBe(255);
    expect(diagonal).toBe(0);
    expect(beside).toBe(255);
    expect(softened).toBeGreaterThan(30);
    expect(bounded).toBe(true);
    expect(coverage).toBe(true);
    expect(inspection).toBe(true);
    expect(opened.said).toEqual([]);
  });

  it("limits inner stroke jumps during a small translation", async () => {
    const { peak, changes, replay } = await tried("movingLines");
    expect(changes).toBeGreaterThan(0);
    expect(peak).toBeLessThan(40);
    expect(replay).toBe(true);
    expect(opened.said).toEqual([]);
  });

  it("gives a centred strip the same partial exposure on either side", async () => {
    const { difference, partial, gap } = await tried("coveredDetail");
    expect(gap).toBeGreaterThan(0);
    expect(partial).toBeGreaterThan(2);
    expect(difference).toBeLessThanOrEqual(2);
    expect(opened.said).toEqual([]);
  });

  it("shows only the nearest detail beneath a visible foreground and reuses its mask", async () => {
    const { base, added, again, swapped, blocked, quiet, closer, away, changed } = await tried("screenLayers");
    expect(base.count).toBe(4);
    expect(added.count).toBe(4);
    expect(again.count).toBe(2);
    for (const result of [added, again, swapped, quiet]) expect(result.pixel).toEqual(GREEN);
    for (const result of [blocked, closer, away, changed]) expect(result.pixel).toEqual([255, 0, 0, 255]);
    expect(opened.said).toEqual([]);
  });

  it("finds the draw under a point, projects a point and casts a ray", async () => {
    const { answers, sides, off, box, none } = await tried("picks");
    expect(answers).toEqual([7, 70000, null]);
    expect(sides).toBe(true);
    expect(off).toBeLessThan(1e-3);
    expect([box!.min[0], box!.max[0], box!.max[2]].map((n) => Math.round(n * 10) / 10)).toEqual([-1.8, 1.8, 5.8]);
    expect(none).toBeNull();
    expect(opened.said).toEqual([]);
  });

  it("reuses visible depth when a later shading asks for occlusion", async () => {
    const { first, added, again, cached } = await tried("depthOnly");
    expect(first.drawElements).toBe(4);
    expect(added.drawElements).toBe(2);
    expect(first.drawArrays).toBe(again.drawArrays);
    expect(added.drawArrays).toBe(cached.drawArrays + 1);
    expect(cached.drawArrays).toBe(again.drawArrays);
  });

  it("filters contact and cast shadows across subpixel steps of the light", async () => {
    const [contact, cast] = await tried("movingShadows");
    expect(contact.step).toBeLessThan(8);
    expect(cast.step).toBeLessThan(32);
    for (const shadow of [contact, cast]) {
      expect(shadow.filtered).toBe(true);
      expect(shadow.moved).toBeGreaterThan(32);
      expect(shadow.replay).toBe(0);
    }
    expect(opened.said).toEqual([]);
  });

  it("keeps non-casters visible to silhouettes and out of contact shadows", async () => {
    const { caster, alias, ghost, rim, rimCaster, mixed, mixedInk, ink, casterAgain } = await tried("screenReads");
    expect(caster[0]).toBeGreaterThan(0);
    expect(caster[1]).toBeGreaterThan(0);
    expect(alias).toEqual(caster);
    expect(ghost[1]).toBe(0);
    expect(rim[0]).toBeGreaterThan(0);
    expect(rimCaster).toEqual(rim);
    expect(mixed[1]).toBeGreaterThan(0);
    expect(mixed[1]).toBeLessThan(caster[1]);
    expect(mixedInk[1]).toBeGreaterThan(0);
    expect(mixedInk[1]).toBeLessThan(casterAgain[1]);
    expect(rim).toEqual(ghost);
    expect(ink[1]).toBe(0);
    expect(casterAgain[1]).toBeGreaterThan(0);
    expect(opened.said).toEqual([]);
  });

  it("applies exposure and colour balance in linear light before bloom", async () => {
    const result = await tried("exposure");
    expect(result.base).toEqual([99, 99, 99, 255]);
    expect(result.up).toEqual([137, 137, 137, 255]);
    expect(result.grade).toEqual([188, 99, 0, 255]);
    expect(result.bloom[0]).toBeGreaterThan(result.up[0]);
    expect(result.bloom[0]).toBeLessThanOrEqual(149);
    expect(result.greenBloom[1]).toBeGreaterThan(result.green[1]);
    expect(result.shown).toEqual(result.texture);
    expect(result.missing).toMatch(/balance/i);
    expect(result.below).toEqual(result.base);
    expect(result.unlit).toEqual(result.source);
    expect(result.invalid).toMatch(/exposure/i);
    expect(result.negative).toMatch(/balance/i);
    expect(result.restored).toEqual(result.base);
    expect(opened.said).toEqual([]);
  });

  it("rolls bright light toward white while retaining distinct stops", async () => {
    const { steps, warm, standard } = await tried("filmic");
    expect(warm[0]).toBeGreaterThan(warm[1]);
    expect(warm[1]).toBeGreaterThan(warm[2]);
    expect(warm[0]).toBeLessThan(255);
    expect(standard.slice(0, 2)).toEqual([255, 255]);
    expect(steps[0]).toBe(0);
    expect(steps[1]).toBeLessThan(25);
    expect(steps[2]).toBeGreaterThan(110);
    expect(steps[2]).toBeLessThan(121);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1]);
    expect(steps.at(-1)).toBeLessThan(255);
  });

  it("admits bloom gradually near its threshold and keeps dark colours clean", async () => {
    const { low, base, edge, cutoff, disabled, invalid } = await tried("softBloom");
    expect(low).toBe(base);
    expect(edge).toBeGreaterThan(cutoff);
    expect(disabled).toBe(cutoff);
    expect(invalid).toMatch(/knee/i);
  });

  it("retains narrow highlights between the centres of bloom pixels", async () => {
    const { hard, soft, restored } = await tried("narrowBloom");
    expect(hard).toBe(0);
    expect(soft).toBeGreaterThan(0);
    expect(restored).toBe(hard);
  });

  it("redraws only what changed", async () => {
    const { same, lit, relit, turned, reshaped, bare } = await tried("work");
    // Only the two draws and their two outlines: the shadow, occlusion and the rest are not redrawn.
    expect(same.drawElements).toBe(4);
    expect(same.bufferData + same.texSubImage2D).toBe(0);
    expect(same.bufferSubData).toBe(1);
    expect(lit.drawElements).toBe(4);
    expect(relit.drawElements).toBe(6);
    expect(relit.drawArrays).toBe(same.drawArrays);
    expect(turned.drawElements).toBe(8);
    expect(turned.bufferSubData).toBe(1);
    expect(reshaped).toMatchObject({ drawElements: 8, bufferSubData: 2 });
    expect(bare.drawElements).toBe(2);
  });

  it("rejects invalid drawing sizes before allocating a context", async () => {
    for (const code of await tried("invalidSizes")) expect(code).toBe("INVALID_SIZE");
  });

  it("retries a failed palette growth and batches full bone rows", async () => {
    expect(await tried("retryPalette")).toEqual({ code: "GPU_LIMIT", uploads: 2, repeated: 0, gl: 0 });
  });

  it("reports failed texture allocation before WebGL binds a null texture", async () => {
    expect(await tried("refusedTexture")).toEqual({ code: "GPU_LIMIT", gl: 0 });
  });

  it("reports an unobserved compile failure as one structured error", async () => {
    await tried("unobserved");
    const records = opened.said.filter(line => line.includes("SHADER_COMPILE"));
    expect(records).toHaveLength(1);
    expect(JSON.parse(records[0])).toEqual({
      level: "error", source: "scena", code: "SHADER_COMPILE", message: "The shading broken does not compile.",
    });
  });

  it("keeps a shading until its replacement is ready, or for good if that does not compile", async () => {
    const { first, kept, second, why, after } = await tried("replaced");
    expect([first, kept, second, after]).toEqual([[255, 0, 0, 255], true, [0, 255, 0, 255], [0, 255, 0, 255]]);
    expect(opened.said.filter(line => line.includes("SHADER_COMPILE"))).toEqual([]);
    expect(why).toMatch(/^ScenaError: The shading look does not compile\.\nERROR: shade, line 1:.*nothing/);
  });

  it("combines a shading and a layer that use the same names, and reports a layer's error by its own line", async () => {
    const { drawn, why } = await tried("joined");
    expect(drawn).toEqual([255, 255, 0, 255]);
    expect(why).toMatch(/^The shading look\+broken does not compile\.\nERROR: broken's shade, line 2:.*nothing/);
  });

  it("draws with the shading named by until while one compiles, then redraws by itself", async () => {
    expect(await tried("until")).toEqual({ drawn: true, then: [255, 255, 0, 255] });
  });

  it("shares the upload budget across consecutive ready calls", async () => {
    expect(await tried("consecutiveUploads")).toEqual({ most: 8, all: 22 });
  });

  it("uploads large textures in parts, each once the GPU has taken the last, and draws a frame when its own are there", async () => {
    expect(await tried("inParts")).toEqual({ untaken: 8, most: 8, all: 48, others: true, early: false, byItself: GREEN });
  });

  it("draws the mip levels it is given, and makes the rest from the smallest", async () => {
    expect(await tried("levels")).toEqual({ given: GREEN, made: GREEN });
  });

  it("lets textures be replaced, written to and dropped while others are half uploaded", async () => {
    expect(await tried("meanwhile")).toEqual({ atOnce: [GREEN, GREEN], later: [GREEN, GREEN], dropped: ["dropped"] });
  });

  it("names a texture whose data is gone, draws the others, and takes it again", async () => {
    expect(await tried("givenAway")).toEqual({ messages: ["The texture gone could not be uploaded: its data is gone. Keep it until the viewer's ready() resolves."], kept: GREEN, again: GREEN });
  });

  it("keeps the old picture when its canvas is resized while the next frame waits", async () => {
    expect(await tried("stretched")).toEqual({ early: false, width: 300, old: GREEN });
  });

  it("frees the buffers a frame is drawn in when the page is hidden, a refused one's too, and draws the same picture again", async () => {
    expect(await tried("hidden")).toEqual({ drawing: true, left: [0, 0], picked: 7, same: true, refused: expect.stringContaining("shine") });
  });

  it("leaves nothing on a canvas once disposed, which can be used again while it is in the page", async () => {
    expect(await tried("disposed")).toEqual({ left: [0, 0], lost: false });
  });

  it("keeps the flat sheets shown last within its budget, and only the current one when hidden", async () => {
    expect(await tried("sheets")).toEqual({ kept: ["b", "c", "d", "e"], large: false, still: true, small: false, lost: true });
  });

  it("blends a sheet in linear light without a screen pattern or a second back face", async () => {
    const [half, clear, full] = await tried("sheet");
    for (let i = 0; i < 16; i += 4) {
      expect(Math.abs(half[i] - 188)).toBeLessThanOrEqual(1);
      expect(Math.abs(half[i + 2] - 188)).toBeLessThanOrEqual(1);
      expect(half[i + 3]).toBe(255);
      expect(clear.slice(i, i + 4)).toEqual([0, 0, 255, 255]);
      expect(full.slice(i, i + 4)).toEqual([255, 0, 0, 255]);
    }
  });

  it("resolves equal-depth folds once and keeps opaque depth across sheets", async () => {
    const { pixels, picks, uploads } = await tried("overlappingSheets");
    // One view and one material buffer on first use. Only the view on a repeat.
    expect(uploads).toEqual([2, 1]);
    expect(picks).toEqual([2, 2]);
    // Linear weights of one half and one quarter encode to 188 and 137 in sRGB.
    const half = [188, 0, 188, 255], blue = [0, 0, 255, 255];
    const expected = [half, [188, 137, 137, 255], half, blue, blue];
    for (const [i, pixel] of pixels.entries()) {
      expect(pixel.every((value, c) => Math.abs(value - expected[i][c]) <= 1), JSON.stringify(pixels)).toBe(true);
    }
    expect(opened.said).toEqual([]);
  });

  it("respects cutouts on a sheet and rejects unknown modes", async () => {
    const { pixels, failure } = await tried("sheetCoverage");
    expect(pixels[0]).toEqual([0, 0, 255, 255]);
    expect(Math.abs(pixels[1][0] - 188)).toBeLessThanOrEqual(1);
    expect(Math.abs(pixels[1][2] - 188)).toBeLessThanOrEqual(1);
    expect(failure).toEqual({ code: "INVALID_SHADING", message: "Unknown surface compositing mode." });
  });

  it("counts partial coverage once before blending a sheet and clears it on the next frame", async () => {
    const [lining, sheet, together, again] = await tried("coveredSheet");
    expect(Math.abs(lining - 128)).toBeLessThanOrEqual(1);
    expect(Math.abs(sheet - 128)).toBeLessThanOrEqual(1);
    expect(Math.abs(together - 191)).toBeLessThanOrEqual(1);
    expect(again).toBe(lining);
    expect(opened.said).toEqual([]);
  });

  it("preserves partial coverage without multisampling", async () => {
    expect(await tried("singleSample")).toEqual([0, 2, 4]);
  });

  it("gives a half-transparent white part half its light on the page", async () => {
    const [red, , , alpha] = await tried("veiled");
    expect(Math.abs((red * alpha) / 255 - 188)).toBeLessThanOrEqual(1);
  });

  it("refuses by name what it cannot draw, and skips a mesh it does not have", async () => {
    expect(await tried("refused")).toEqual({
      unknown: "The viewer has no shading named nobody: add it with viewer.shading first.",
      value: "The shading plain declares no value shine.",
      uneven: "The mesh bad has 45 vertices and 3 numbers of uvs, which needs 2 per vertex.",
      ragged: "The mesh bad has 4 numbers of positions, which needs 3 per vertex.",
      index: "The mesh bad has 45 vertices, and its indices refer to vertex 45.",
      box: "The mesh bad has a box that is not finite.",
      place: "The mesh left is drawn with a place that is not finite.",
      lines: "The overlay on left has 2 lines and 6 numbers of ends, which needs 6 for each.",
      shrunk: "The texture bad is 4 by 4 and cannot be drawn at 3 by 2, which does not divide it.",
      texture: "The texture bad is 4 by 4 in rgba8: 64 bytes, and 8 were given.",
      outside: "2 by 1 texels at 1, 0 are not all in dot, or are not all given.",
      narrow: "The texture bad is 6 by 4 in bc7, and WebGL needs whole blocks of 4 by 4: pass it as rgba8.",
      levels: "The texture bad has 9 levels, and 3 is the most at its size.",
      key: "The key far moves vertex 9999, and the mesh left has 561.",
      wide: expect.stringMatching(/^The shading wide takes 67216 bytes of values/),
      absent: null,
    });
  });

  it("keeps drawing the old shading while its replacement compiles, then draws the replacement by itself", async () => {
    expect(await tried("grown")).toEqual({ meanwhile: [255, 0, 0, 255], then: [0, 0, 255, 255] });
  });

  it("draws the next frame correctly after one that threw, after keys were removed, and after a refused shading", async () => {
    expect(await tried("unharmed")).toEqual({ threw: true, afterThrow: 0, afterKeys: 0, refused: true, afterRefusal: 0 });
  });

  it("draws a canvas once it is shown, and does not grow one without a CSS size", async () => {
    const { hidden, shown, first, later } = await tried("sized");
    expect(hidden).toBe(false);
    expect(shown).toBe(true);
    expect(later).toEqual(first);
  });

  it("lists what a frame names and the viewer lacks, and rejects once disposed", async () => {
    expect(await tried("absent")).toEqual({ missing: { meshes: ["nobody"], textures: ["bark"], shadings: ["moss"] }, ready: "The viewer has been disposed.", capture: null });
  });

  it("draws again after its context is lost and restored, its shadings kept", async () => {
    const { before, during, after } = await tried("lost");
    expect(during).toBe(false);
    expect(after).toEqual(before);
  });

  it("follows its canvas's size, and draws the last frame again if there is no new one", async () => {
    expect(await tried("resized")).toEqual({ before: [200, 160], after: [300, 160], unchanged: true });
  });
});
