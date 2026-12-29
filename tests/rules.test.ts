import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** The folders of `src`, each with those it may import from. `docs/DESIGN.md` describes them. */
const FOLDERS: Readonly<Record<string, readonly string[]>> = {
  math: [],
  examples: ["math", "contract"],
  contract: ["math"],
  colour: ["math", "contract"],
  camera: ["math", "contract"],
  keys: ["contract"],
  glsl: ["contract", "colour"],
  gpu: ["math", "contract", "keys", "glsl"],
  passes: ["math", "contract", "glsl", "gpu"],
  viewer: ["math", "contract", "gpu", "passes"],
  shadings: ["contract"],
  flat: ["contract", "colour", "glsl", "gpu"],
  wire: ["math", "contract", "viewer"],
};

const VAGUE = /(^|\/)(util|utils|common|helpers?|misc|shared)(\/|\.)/;

const files = ["src", "tests", "playground", "bench"].flatMap((folder) => within(join(ROOT, folder)))
  .map((path) => ({ at: relative(ROOT, path).replaceAll("\\", "/"), path, text: readFileSync(path, "utf8") }));

function within(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? within(join(folder, one.name)) : /\.(ts|html|css)$/.test(one.name) ? [join(folder, one.name)] : []));
}

const lines = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((line) => line.trim() !== "" && !/^\s*\/\//.test(line)).length;

describe("the source", () => {
  it("imports only from the folders it may", () => {
    const wrong = files.filter(({ at }) => at.startsWith("src/") && !at.endsWith(".test.ts")).flatMap(({ at, path, text }) => {
      const from = at.split("/")[1];
      if (from === "index.ts") return [];
      return [...text.matchAll(/from "(\.[^"]+)"/g)].flatMap(([, to]) => {
        const folder = relative(join(ROOT, "src"), join(dirname(path), to)).replaceAll("\\", "/").split("/")[0];
        return folder === from || FOLDERS[from]?.includes(folder) ? [] : [`${at} imports ${to}`];
      });
    });
    expect(wrong).toEqual([]);
  });

  it("needs no package to run", () => {
    const wrong = files.filter(({ at, text }) => at.startsWith("src/") && !at.endsWith(".test.ts") && /from "[^.]/.test(text));
    expect(wrong.map(({ at }) => at)).toEqual([]);
  });

  it("is in files of one subject, 500 lines of code at most", () => {
    expect(files.filter(({ text }) => lines(text) > 500).map(({ at, text }) => `${at}: ${lines(text)}`)).toEqual([]);
    expect(files.filter(({ at }) => VAGUE.test(at)).map(({ at }) => at)).toEqual([]);
  });

  it("holds no word of the unshared list", () => {
    const list = join(ROOT, "local/unsaid.txt");
    const unsaid = existsSync(list) ? readFileSync(list, "utf8").split(/\r?\n/).filter((word) => word !== "") : [];
    expect(files.filter(({ text }) => unsaid.some((word) => text.includes(word))).map(({ at }) => at)).toEqual([]);
  });
});
