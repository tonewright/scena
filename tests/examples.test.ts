import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FOLDER = `${ROOT}node_modules/.cache/examples/`;

it("every example of the README is typed as it stands", () => {
  const examples = [...readFileSync(`${ROOT}README.md`, "utf8").matchAll(/```ts\n([\s\S]*?)```/g)].map(([, code]) => code);
  expect(examples.length).toBeGreaterThan(3);
  rmSync(FOLDER, { recursive: true, force: true });
  mkdirSync(FOLDER, { recursive: true });
  examples.forEach((code, at) => writeFileSync(`${FOLDER}${at}.ts`, code));
  const paths = Object.fromEntries(["", "/flat", "/wire"].map((entry) => [`@tonewright/scena${entry}`, [`../../../src${entry}/index.ts`]]));
  writeFileSync(`${FOLDER}tsconfig.json`, JSON.stringify({ extends: "../../../tsconfig.json", compilerOptions: { paths, types: ["vite/client"] }, include: ["*.ts"] }));
  const { stdout, status } = spawnSync(process.execPath, [`${ROOT}node_modules/typescript/bin/tsc`, "-p", FOLDER], { encoding: "utf8" });
  expect([stdout, status]).toEqual(["", 0]);
}, 60_000);
