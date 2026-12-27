import { controls, css, plain, shading, STUDIO, Viewer, type Box, type Draw, type Shading } from "../src/index.ts";
import { knot } from "../tests/shapes.ts";
import { glb } from "./open/glb.ts";
import type { Opened, Opener } from "./open/opened.ts";
import { scna } from "./open/scna.ts";

const OPENERS: Readonly<Record<string, Opener>> = { glb, scna };

const KNOT: Opened = {
  meshes: ["knot"], textures: [], parts: [{ mesh: "knot", colour: css("#d8483f") }],
  hand: (viewer) => viewer.mesh("knot", knot(2, 3, 0.26)),
};

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const told = find("told");
const why = find("why");
const models = find<HTMLSelectElement>("models");
const shade = find<HTMLTextAreaElement>("shade");
const checked = (id: string) => find<HTMLInputElement>(id).checked;

const viewer = new Viewer(find<HTMLCanvasElement>("stage"), { shadings: [plain] });
let model = KNOT;
let looks: Shading = plain;
KNOT.hand(viewer);
const camera = controls(viewer.canvas, whole(KNOT), () => viewer.changed());

/** The box around every part at its transform. */
function whole({ parts }: Opened): Box {
  return viewer.box(...parts) ?? { min: [-1, -1, -1], max: [1, 1, 1] };
}

viewer.frames(({ aspect }) => {
  const gloss = find<HTMLInputElement>("gloss").valueAsNumber;
  const draws = model.parts.map(({ normal, base, colour, coverage, ...part }, id): Draw => ({
    ...part, id, material: { shading: looks.name, base, colour, coverage, textures: { normal }, values: { gloss } },
  }));
  return {
    draws, camera: camera.camera(aspect), light: STUDIO,
    outline: checked("outline") ? { colour: css("#101116"), width: 1.4 } : undefined,
    finish: { bloom: checked("bloom") ? { threshold: 0.9, strength: 0.7, halo: 1.5 } : undefined, floor: checked("floor") ? 0.35 : 0 },
    show: checked("unlit") ? "unlit" : undefined,
  };
});

async function open(name: string, bytes: Promise<ArrayBuffer>): Promise<void> {
  try {
    const opener = OPENERS[name.split(".").pop()?.toLowerCase() ?? ""];
    if (!opener) throw new Error(`The playground opens ${Object.keys(OPENERS).map((one) => `.${one}`).join(" and ")} files.`);
    show(await opener(await bytes));
  } catch (error) {
    told.textContent = `${name}: ${(error as Error).message}`;
  }
}

function show(next: Opened): void {
  viewer.drop(model);
  try {
    next.hand(viewer);
  } catch (error) {
    viewer.drop(next);
    model.hand(viewer);
    throw error;
  }
  model = next;
  camera.focus(whole(next));
  told.textContent = `${next.parts.length} ${next.parts.length === 1 ? "part" : "parts"}, ${next.textures.length} textures`;
}

let typed: ReturnType<typeof setTimeout> | undefined;
shade.value = plain.shade.trim();
shade.addEventListener("input", () => {
  clearTimeout(typed);
  typed = setTimeout(async () => {
    try {
      const next = shading({ name: "typed", textures: ["normal"], values: { gloss: "float" }, until: "plain", shade: shade.value });
      viewer.shading(next);
      await viewer.ready([next.name]);
      looks = next;
      why.textContent = "";
      viewer.changed();
    } catch (error) {
      why.textContent = (error as Error).message;
    }
  }, 200);
});

find("file").addEventListener("change", ({ target }) => {
  const file = (target as HTMLInputElement).files?.[0];
  if (file) void open(file.name, file.arrayBuffer());
});
const main = document.querySelector("main")!;
for (const kind of ["dragover", "dragleave", "drop"] as const) {
  main.addEventListener(kind, (event) => {
    event.preventDefault();
    main.classList.toggle("over", kind === "dragover");
    const file = event.dataTransfer?.files[0];
    if (kind === "drop" && file) void open(file.name, file.arrayBuffer());
  });
}
for (const input of document.querySelectorAll("fieldset input, #gloss")) input.addEventListener("input", () => viewer.changed());

// Models in `local/`, which the dev server lists.
const kept = await fetch("/local/").then((reply) => (reply.ok ? (reply.json() as Promise<string[]>) : []), () => []);
models.append(...["A knot", ...kept].map((name) => new Option(name)));
models.addEventListener("change", () => {
  if (models.selectedIndex === 0) show(KNOT);
  else void open(models.value, fetch(`/local/${models.value.split("/").map(encodeURIComponent).join("/")}`).then((reply) => reply.arrayBuffer()));
});
viewer.canvas.addEventListener("click", async ({ offsetX, offsetY }) => {
  const id = await viewer.pick(offsetX, offsetY);
  if (id !== null) told.textContent = `Part ${id + 1} of ${model.parts.length}, mesh ${model.parts[id].mesh}`;
});
