import { open } from "../tests/browser.ts";

/**
 * `npm run bench`: three runs on this machine's GPU. The table is from the last, when shaders are cached and the code
 * is warm.
 */
const { page, said, close } = await open("bench", "measure", true);
await page.setViewportSize({ width: 1785, height: 1137 });
const runs = [];
for (let run = 0; run < 3; run++) runs.push(await page.evaluate(() => window.measure(60)));
await close();
for (const line of said) console.warn(line);

const { gpu, drawn, open: _, ...rows } = runs[2];
console.log(`${gpu}, ${drawn.join(" by ")}`);
console.log(`open       ${runs.map((run) => `${run.open.toFixed(0)} ms`).join(", ")}`);
for (const [name, row] of Object.entries(rows)) {
  const told = typeof row === "number" ? `${row.toFixed(1)} ms` : Object.entries(row).map(([part, ms]) => `${part} ${ms.toFixed(2)} ms`).join(", ");
  console.log(`${name.padEnd(11)}${told}`);
}
