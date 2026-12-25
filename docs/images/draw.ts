import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

import { open } from "../../tests/browser.ts";

/** `npm run hero`: draws the README's picture, on the paper it is shown on. */
const PAPER = [244, 240, 232] as const;
const FOLDER = fileURLToPath(new URL("./", import.meta.url));

const { page, close } = await open("tests/pictures", "draw");
const { width, height, data } = await page.evaluate(() => window.draw("hero", 640, 250));
await close();
const picture = new PNG({ width, height });
const drawn = Buffer.from(data, "base64");
for (let at = 0; at < drawn.length; at += 4) {
  const there = drawn[at + 3] / 255;
  for (let channel = 0; channel < 3; channel++) picture.data[at + channel] = Math.round(drawn[at + channel] * there + PAPER[channel] * (1 - there));
  picture.data[at + 3] = 255;
}
mkdirSync(FOLDER, { recursive: true });
writeFileSync(`${FOLDER}hero.png`, PNG.sync.write(picture));
