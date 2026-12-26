import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FOLDER = `${ROOT}node_modules/.cache/examples/`;

it("every example in the docs compiles", () => {
  const examples = ["README.md", "docs/SHADINGS.md"].flatMap((doc) => {
    const found = [...readFileSync(ROOT + doc, "utf8").matchAll(/```ts\n([\s\S]*?)```/g)].map(([, code]) => code);
    expect(found, doc).not.toEqual([]);
    return found;
  });
  rmSync(FOLDER, { recursive: true, force: true });
  mkdirSync(FOLDER, { recursive: true });
  examples.forEach((code, at) => writeFileSync(`${FOLDER}${at}.ts`, code));
  const paths = Object.fromEntries(["", "/flat", "/wire"].map((entry) => [`@tonewright/scena${entry}`, [`../../../src${entry}/index.ts`]]));
  writeFileSync(`${FOLDER}tsconfig.json`, JSON.stringify({ extends: "../../../tsconfig.json", compilerOptions: { paths, types: ["vite/client"] }, include: ["*.ts"] }));
  const { stdout, status } = spawnSync(process.execPath, [`${ROOT}node_modules/typescript/bin/tsc`, "-p", FOLDER], { encoding: "utf8" });
  expect([stdout, status]).toEqual(["", 0]);
}, 60_000);
