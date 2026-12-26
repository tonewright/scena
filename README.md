# Scena

**Status:** partly built, 2026-12-26. Early: no released program uses it yet, and the interface will change.

Draws textured models in a web page. You pass meshes and textures as typed arrays, and write the shading of each part in a
few lines of GLSL. Scena provides the camera, shadows, ambient occlusion, outlines, bloom, picking and overlays. It is
written in TypeScript on WebGL2 and has no dependencies.

![Three knots: a plain glossy red one, a two-tone cel-shaded yellow one with ink outlines, and a teal one like velvet](docs/images/hero.png)

*The same mesh with three shadings. The second and third take about ten lines of GLSL each.*

- **Any axis convention.** Each mesh states its up axis, facing, handedness and winding, so its coordinates need no
  conversion. A mesh can have shape keys and up to eight bones per vertex.
- **Your own shading.** A shading is GLSL for a surface and its lighting. TypeScript checks the materials that use it, and
  you can replace it while it is on screen.
- **Block textures.** BC1 to BC5 and BC7, where the GPU supports them. `viewer.formats` lists what it can read.
- **Fast.** A character of 160,000 vertices in 44 parts takes under 1 ms of GPU time on an RTX 4090 when the camera or the
  pose changes, and up to 1.4 ms when a shape key does ([how it was measured](docs/BENCHMARKS.md)). When nothing changes,
  nothing is drawn.
- **Compiles in the background** where the browser supports `KHR_parallel_shader_compile`. Picking does not wait for the GPU.
  Large textures are uploaded in parts, so the page keeps responding while a model loads. A mesh is uploaded at once.
- **Recovers from a lost WebGL context.** Shadings are kept. `viewer.restored` tells you when to add meshes and textures
  again.

## Use

Scena is not on npm or crates.io yet. Install it from GitHub, which builds it with Node 22.18 or later. Pin a commit, because
the interface still changes:

```
npm install github:tonewright/scena#<commit>
```

It needs a bundler, such as Vite, and a canvas on the page. CSS sets the canvas's size, and Scena sets its pixel dimensions:

```html
<canvas style="width: 100%; height: 100vh"></canvas>
<script type="module" src="./main.ts"></script>
```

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
}));
```

Drag to turn, scroll to zoom, drag with Shift or the right button to pan. Call `viewer.changed()` when something in the
frame changes; nothing is drawn otherwise. Light directions are relative to the camera, so the light stays put as the view
turns.

**Do not change a frame, or anything in it, after passing it to the viewer.** Materials, poses, shape key weights, scene
values and overlays are compared by reference, so an edit in place is not seen. Make a new object or array instead.

**Call `viewer.dispose()` when you are done with a viewer.** One that is open but not drawing keeps little: after two seconds
without a frame, or when the page is hidden, it frees the buffers it draws in, and the next frame makes them again.

**Do not change a texture's `data` until `await viewer.ready()` returns.** A frame that uses a texture still uploading waits
for it, and the canvas keeps the old picture. To keep moving meanwhile, pass frames without the new textures until then.

Boxes and cameras are in Scena's space: right-handed, Z up, facing +Y. Matrices are column-major.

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

`viewer.shading(it)` adds a shading later, or replaces the one of the same name. If it does not compile, the error gives the
line in your GLSL, and the previous shading stays in use. [SHADINGS](docs/SHADINGS.md) lists everything a shading can read,
and shows how to write a layer: an effect, such as frost, that works over any shading.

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
`cargo add --git https://github.com/tonewright/scena scena-wire`; it needs Rust 1.88 or later:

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
| `camera` | a view and a perspective projection matrix, from `orbit` or your own |
| `light` | a key light that casts the shadow, a fill, a back light, sky and ground |
| `scene` | values a shading reads that are the same for the whole frame |
| `poses`, `morphs` | bone matrices and shape key weights, by mesh |
| `outline` | a line around each draw, which needs normals, and along its inner folds; a vertex colour channel can scale its width |
| `finish` | bloom, a reflecting floor, a tone curve |
| `show` | a debug view: the unlit colour, or one texture's stored values |
| `over` | lines and dots drawn over the model, or a heat map from one value per vertex |

`viewer.missing(frame)` lists the meshes, textures and shadings its draws use that the viewer does not have.

## What it does not do

- **Read files.** You pass arrays. The playground's `.glb` reader is an example, not part of the library.
- **Play animations.** You pass a pose for each frame.
- **Smooth transparency.** Transparent parts need no sorting, but show a fine grain close up.
- **Large scenes.** It is meant for one model or a few: no culling, instancing or environment maps. For a scene, use
  [three.js](https://threejs.org) or [Babylon.js](https://www.babylonjs.com).

## Browser support

Scena needs WebGL2 and `EXT_color_buffer_float`, and throws a `ScenaError` without them. It is compiled to ES2022. It is
tested only in Chromium, not in Firefox or Safari. On a touch screen, `controls` turns the model but does not zoom or pan.

## More

[DESIGN](docs/DESIGN.md) describes the source folders, the decisions and the planned work. [CHANGELOG](CHANGELOG.md) lists
changes. [CONTRIBUTING](CONTRIBUTING.md) explains how to report a problem and how to contribute.

[GPL-3.0-or-later](LICENSE): a program distributed with Scena in it must be under the GPL too. Third-party work is listed in
[NOTICES](NOTICES.md).
