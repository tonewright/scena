# Scena

**Status:** partly built, 2026-12-25. Early: no program ships it yet, and its interface will still change.

Draws textured models in a web page, from any game or tool, each part in any look. You hand it meshes and textures as
their files keep them and write a look as a few lines of GLSL; it brings the camera, the shadow, occlusion, outlines,
bloom, picking and overlays. In TypeScript on WebGL2, with no dependency.

![Three knots: a plain glossy red one, a two-tone cel-shaded yellow one with ink outlines, and a teal one like velvet](docs/images/hero.png)

*One mesh in three looks. The second and third are about ten lines each.*

- **Any game's model.** A mesh keeps its own axes, hand and winding, and a texture its block format, so your arrays go
  to the GPU as they are. Eight bones a vertex, shape keys, block textures BC1 to BC5 and BC7.
- **Any look.** A shading says what a part is and how light meets it, and is checked as you type its material. It can be
  rewritten while it is on screen.
- **Fast.** A character of 160,000 vertices in 44 parts is drawn at 2568 by 1636 in 0.2 ms of the page's time and under
  a millisecond of an RTX 4090's, with shadow, occlusion, outline and bloom ([how it was measured](docs/BENCHMARKS.md)).
  Nothing runs while nothing changes.
- **Never in the way.** Shaders compile beside the page and picks do not wait for the GPU. After a lost context your shadings are
  still held, and `viewer.restored` tells you when to hand the meshes and textures over again.

## Use

```
npm install github:tonewright/scena
```

The canvas is as large as your CSS makes it, and Scena keeps its pixels in step.

**Draw a model.** Heavy things are held by a name you choose. A frame then says, whole, what is drawn:

```ts
import { controls, css, GLTF, plain, STUDIO, Viewer } from "@tonewright/scena";

const viewer = new Viewer(document.querySelector("canvas")!, { shadings: [plain] });
viewer.mesh("roof", {
  space: GLTF,
  positions: new Float32Array([-1, 0, 0, 1, 0, 0, 0, 1.5, 0]),
  indices: new Uint16Array([0, 1, 2]),
});

const camera = controls(viewer.canvas, viewer.box("roof")!, () => viewer.changed());
const red = plain.material({ colour: css("#d8483f"), values: { gloss: 0.6 } });

viewer.frames(({ aspect }) => ({
  draws: [{ mesh: "roof", material: red }],
  camera: camera.camera(aspect),
  light: STUDIO,
  outline: { colour: css("#1c1a22"), width: 1.5 },
}));
```

Drag turns it, the wheel zooms, and Shift slides it. Call `viewer.changed()` when something a frame says has changed;
between those calls, nothing runs. The light's directions are the eye's, so the key stays over your shoulder as the camera
turns.

**What you hand over is told apart by which object it is.** A frame, a material or a pose that changed is another object or
another array; one written into again looks unchanged, and nothing moves.

**Write a look.** `shade` answers the light a pixel sends back. What it declares is what a material may set:

```ts
import { css, shading, Viewer } from "@tonewright/scena";

export const toon = shading({
  name: "toon",
  textures: ["ramp"],
  values: { deep: "vec3" },
  shade: `
vec3 shade(Surface s, Light l) {
  float day = max(dot(s.normal, l.key), 0.0);
  day *= reaches(day);                                   // the shadow
  float band = has_ramp ? texture(ramp, vec2(day, 0.5)).r : step(0.3, day);
  return mix(material.deep, s.colour, band);
}`,
});

const viewer = new Viewer(document.querySelector("canvas")!, { shadings: [toon] });
viewer.texture("soft", { format: "rgba8", width: 4, height: 1, srgb: false, data: new Uint8Array([0, 0, 0, 255, 90, 90, 90, 255, 230, 230, 230, 255, 255, 255, 255, 255]) });

export const roof = toon.material({ colour: css("#d9a33c"), textures: { ramp: "soft" }, values: { deep: css("#8c3b2a") } });
```

**Lay something over it.** A layer is written once and lies on any look. The two are joined in one shader, so it costs no
pass of its own:

```ts
import { layer, layered, plain } from "@tonewright/scena";

const frost = layer({
  name: "frost",
  values: { much: "float" },
  shade: `
vec3 shade(Surface s, Light l, vec3 under) {
  return mix(under, vec3(0.8, 0.9, 1.0), material.much * max(dot(s.normal, l.up), 0.0));
}`,
});

export const frosted = layered(plain, frost);           // a look like any other, for the viewer to hold
export const step = frosted.material({ base: "stone" }, { frost: { values: { much: 0.7 } } });
```

`viewer.shading(it)` holds one later, or in place of the one of its name. A shader that does not compile says so by its own line, and what was worn stays on
screen. [SHADINGS](docs/SHADINGS.md) is the whole of what a look can read.

**Pose it, reshape it, ask it things:**

```ts
import type { Frame, Viewer } from "@tonewright/scena";

/** `bones` holds a 3x4 matrix a bone, row by row, from rest to the pose: another array for each pose. */
export function posed(frame: Frame, bones: Float32Array, smile: number): Frame {
  return { ...frame, poses: { body: bones }, morphs: { body: new Map([["smile", smile]]) } };
}

export async function under(viewer: Viewer, event: MouseEvent): Promise<number | null> {
  return viewer.pick(event.offsetX, event.offsetY); // the draw's `id`
}

export async function still(viewer: Viewer): Promise<ImageData | null> {
  const picture = await viewer.capture();
  return picture && new ImageData(picture.data, picture.width, picture.height);
}
```

**Send models from Rust.** [`scena-wire`](crates/scena-wire) writes meshes, keys and textures as one payload, and the
page reads its arrays where they lie ([WIRE](docs/WIRE.md)):

```ts
import type { Viewer } from "@tonewright/scena";
import { load, read } from "@tonewright/scena/wire";

export async function open(viewer: Viewer, url: string): Promise<void> {
  load(viewer, read(await (await fetch(url)).arrayBuffer()));
}
```

**Show one texture flat**, any channel at any level, reading a large file only as far as the view needs:
`FlatViewer`, from `@tonewright/scena/flat`.

## Try it

```
git clone https://github.com/tonewright/scena && cd scena
npm install
npm run play
```

The playground opens `.glb` files and `scena-wire`'s payloads, dropped on it or kept in `local/`, and compiles a shading
as you type it.

## What a frame can say

| | |
| :--- | :--- |
| `draws` | parts in order: a run of a mesh's triangles, its material, where it stands, its `id`, a highlight |
| `camera`, `light` | two matrices, made by `orbit` or your own; a key that casts the shadow, a fill, a back light, sky and ground |
| `poses`, `morphs` | bones and shape keys, by mesh |
| `outline` | a line round each draw, its width by vertex colour where a game keeps it there, and along folds inside |
| `finish` | bloom, a mirroring floor, a tone curve |
| `show` | the base colour alone, or any texture as it is stored, one channel at a time |
| `over` | lines and dots seen through the model, or a value a vertex as a heat map |

`viewer.missing(frame)` lists what a frame names and nobody handed over, for when something you expect is not there.

Every public item has a word on it in the editor, and [DESIGN](docs/DESIGN.md) says why it is shaped so.

## Not here

- **A file format's reader.** A mesh is arrays; the playground's `.glb` reader is an example, not a part of the library.
- **Animation.** You pass a pose; Scena does not sample a clip.
- **Sorted glass.** See-through parts are drawn by coverage, seventeen steps of it, so they need no order and show a fine
  grain close up.
- **Whole scenes.** One model, or a few, on a stage: no culling, no instancing, no environment maps. For a world, use
  [three.js](https://threejs.org) or [Babylon.js](https://www.babylonjs.com).

It needs WebGL2 with float render targets, which every current browser has on a desktop GPU.

## More

[DESIGN](docs/DESIGN.md) has the layers, the choices made and what comes next. [CHANGELOG](CHANGELOG.md) says what
changed, and [CONTRIBUTING](CONTRIBUTING.md) how to change it: `npm test` needs nothing private.

In Italian a scena is a stage, and in opera the scene played on it.

[GPL-3.0-or-later](LICENSE), so a program that ships Scena is under the GPL too. What it is built with is in
[NOTICES](NOTICES.md).
