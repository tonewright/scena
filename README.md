# Scena

**Status:** partly built, 2026-12-26. Early: no released program uses it yet, and the interface will change.

Draws textured models in a web page, from any game or tool. You pass meshes and textures in their original layout and write
the shading of each part in a few lines of GLSL. Scena provides the camera, shadows, ambient occlusion, outlines, bloom,
picking and overlays. It is written in TypeScript on WebGL2 and has no dependencies.

![Three knots: a plain glossy red one, a two-tone cel-shaded yellow one with ink outlines, and a teal one like velvet](docs/images/hero.png)

*The same mesh with three shadings. The second and third take about ten lines of GLSL each.*

- **Any model.** Each mesh states its own axes, handedness and winding, and its arrays are uploaded unchanged. Block textures
  with mip levels are too; one with a single level is converted to RGBA8 so that mips can be made. Up to eight bones per
  vertex, shape keys, and BC1 to BC5 and BC7 textures.
- **Your own shading.** A shading is GLSL for a surface and its lighting. TypeScript checks the materials that use it, and
  you can replace it while it is on screen.
- **Fast.** A character of 160,000 vertices in 44 parts takes 0.2 to 0.3 ms of page time and under 1 ms on an RTX 4090, at
  2568 by 1636 with shadow, occlusion, outline and bloom ([how it was measured](docs/BENCHMARKS.md)). When nothing changes,
  nothing is drawn.
- **Does not block the page.** Shaders compile in the background where the browser supports `KHR_parallel_shader_compile`,
  and picking does not wait for the GPU. After a lost WebGL context, shadings are kept, and the callback you pass to
  `viewer.restored` runs so you can add meshes and textures again.

## Use

```
npm install github:tonewright/scena
```

CSS sets the canvas's size. Scena sets its pixel dimensions.

**Draw a model.** Add meshes and textures once, by name. Each frame then describes everything to draw:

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

Drag to turn, scroll to zoom, drag with Shift or the right button to pan. Call `viewer.changed()` when something in the
frame changes; nothing is drawn otherwise. Light directions are relative to the camera, so the light stays put as the view
turns.

**Do not change a frame, or anything in it, after passing it to the viewer.** Materials, poses, shape key weights, scene
values and overlays are compared by reference, so an edit in place is not seen. Make a new object or array instead.

**Write a shading.** `shade` returns a pixel's colour in linear light. A material sets the textures and values that the
shading declares:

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

**Add a layer.** A layer is an effect that works over any shading. The two are compiled into one shader, so it needs no extra
pass:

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

export const frosted = layered(plain, frost);           // a shading like any other: add it with viewer.shading
export const step = frosted.material({ base: "stone" }, { frost: { values: { much: 0.7 } } });
```

`viewer.shading(it)` adds a shading later, or replaces the one of the same name. If it does not compile, the error gives the
line in your GLSL, and the previous shading stays in use. [SHADINGS](docs/SHADINGS.md) lists everything a shading can read.

**Pose, reshape, pick and capture:**

```ts
import type { Frame, Viewer } from "@tonewright/scena";

/** `bones` holds a 3x4 matrix per bone, row by row, from the rest position to the pose. Pass a new array for each pose. */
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

**Send models from Rust.** [`scena-wire`](crates/scena-wire) writes meshes, shape keys and textures into one payload, and the
page reads the arrays without copying them ([WIRE](docs/WIRE.md)). Add it with
`cargo add --git https://github.com/tonewright/scena scena-wire`:

```rust
use scena_wire::{Mesh, Payload, Space};
let positions = [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]];
let mut payload = Payload::new();
payload.mesh("triangle", &Mesh::new(Space::GLTF, &positions, &[0, 1, 2]))?;
let bytes = payload.finish()?;
```

Then add it to a viewer in the page:

```ts
import type { Viewer } from "@tonewright/scena";
import { load, read } from "@tonewright/scena/wire";

export async function open(viewer: Viewer, url: string): Promise<void> {
  load(viewer, read(await (await fetch(url)).arrayBuffer()));
}
```

**Show one texture flat.** `FlatViewer`, from `@tonewright/scena/flat`, shows any channel and any mip level of a texture. It
tells you which levels the view needs, so you can read only those from a large file.

## Try it

```
git clone https://github.com/tonewright/scena && cd scena
npm install
npm run play
```

The playground opens `.glb` files, and `scena-wire` payloads saved as `.scna`. Drop one on the page or put it in `local/`. It
compiles a shading as you type it.

## What a frame contains

| Field | |
| :--- | :--- |
| `draws` | the parts, in drawing order: a range of a mesh's triangles, its material, transform, `id` and highlight |
| `camera` | a view and a projection matrix, from `orbit` or your own |
| `light` | a key light that casts the shadow, a fill, a back light, sky and ground |
| `scene` | values a shading reads that are the same for the whole frame |
| `poses`, `morphs` | bone matrices and shape key weights, by mesh |
| `outline` | a line around each draw and along its inner folds; a vertex colour channel can scale its width |
| `finish` | bloom, a reflecting floor, a tone curve |
| `show` | a debug view: the unlit colour, or one texture's stored values |
| `over` | lines and dots drawn over the model, or a heat map from one value per vertex |

`viewer.missing(frame)` lists the meshes, textures and shadings a frame names that the viewer does not have.
Every public item has a doc comment.

## What it does not do

- **Read files.** You pass arrays. The playground's `.glb` reader is an example, not part of the library.
- **Play animations.** You pass a pose for each frame.
- **Smooth transparency.** Transparent parts use multisample coverage in 17 steps. They need no sorting, but show a fine
  grain close up.
- **Large scenes.** It is meant for one model or a few: no culling, instancing or environment maps. For a scene, use
  [three.js](https://threejs.org) or [Babylon.js](https://www.babylonjs.com).
- **Run without WebGL2** and `EXT_color_buffer_float`, which current desktop browsers support.

## More

[DESIGN](docs/DESIGN.md) describes the layers, the decisions and the planned work. [CHANGELOG](CHANGELOG.md) lists changes.
[CONTRIBUTING](CONTRIBUTING.md) explains how to contribute; `npm test` needs no private access.

[GPL-3.0-or-later](LICENSE): a program distributed with Scena in it must be under the GPL too. Third-party work is listed in
[NOTICES](NOTICES.md).
