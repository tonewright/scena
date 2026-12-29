<h1 align="center">Scena</h1>

<p align="center">Draw textured models in a web page, each part with shading you write.</p>

<p align="center">
  <a href="https://github.com/tonewright/scena/actions/workflows/check.yml"><img src="https://github.com/tonewright/scena/actions/workflows/check.yml/badge.svg?branch=main&amp;event=push" alt="Check Scena"></a>
  <img src="https://img.shields.io/badge/WebGL-2-d9c08a?labelColor=161920" alt="WebGL 2">
  <img src="https://img.shields.io/badge/dependencies-none-d9c08a?labelColor=161920" alt="No dependencies">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--or--later-d9c08a?labelColor=161920" alt="GPL-3.0-or-later"></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#examples">Examples</a> ·
  <a href="docs/SHADINGS.md">Shadings</a> ·
  <a href="#performance">Performance</a> ·
  <a href="docs/DESIGN.md">Design</a>
</p>

![A blue-haired portrait in cel shading with soft outlines and polished jewellery](docs/images/hero.png)

*Run `npm run hero` for the [portrait example](tests/pictures/portrait.ts) with [generated meshes and textures](src/examples/portrait.ts).*

You pass meshes and textures as typed arrays, and a few lines of GLSL for the look of each part. Scena adds the camera,
shadows, ambient occlusion, outlines, bloom, picking and overlays. It is for viewers and tools that show models from games.

- **Your own shading.** Write GLSL for a surface and its lighting. TypeScript checks the materials that use it, and you can
  replace it while it is on screen.
- **Models as they are.** A mesh states its up axis, facing, handedness and winding, so you convert nothing. It can have
  shape keys and eight bones per vertex, and textures in BC1 to BC5 and BC7 where the GPU reads them.
- **Fast.** A character of 160,000 vertices takes [0.5 to 1.4 ms](#performance) of GPU time. When nothing changes, nothing
  is drawn. Large textures are uploaded in parts, so the page keeps responding.

## Install

```sh
npm install github:tonewright/scena
```

Scena is new and its interface will change. npm builds it from GitHub with Node 22.18 or later, and your lock file keeps the
commit you got. npm 12 needs `--allow-git=root` too. Your page needs a bundler, such as [Vite](https://vite.dev).

The browser needs ES2022, WebGL2 and `EXT_color_buffer_float`. Scena is tested only in Chromium,
not in Firefox or Safari. On a touch screen you can turn a model, but not zoom or pan.

To try it without a page of your own, run the playground, open the address it prints and drop a `.glb` file on it:

```sh
git clone https://github.com/tonewright/scena && cd scena
npm install
npm run play
```

## Examples

Draw a red cube that you can turn. CSS sets the canvas's size:

```html
<canvas style="width: 100%; height: 100vh"></canvas>
<script type="module" src="./main.ts"></script>
```

```ts
import { controls, css, GLTF, plain, STUDIO, Viewer } from "@tonewright/scena";

const viewer = new Viewer(document.querySelector("canvas")!, { shadings: [plain] });
viewer.mesh("cube", {
  space: GLTF,
  positions: new Float32Array([-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1]),
  indices: new Uint16Array([
    4, 5, 6, 4, 6, 7, 1, 0, 3, 1, 3, 2, 0, 4, 7, 0, 7, 3, 5, 1, 2, 5, 2, 6, 7, 6, 2, 7, 2, 3, 0, 1, 5, 0, 5, 4,
  ]),
});

const camera = controls(viewer.canvas, viewer.box("cube")!, () => viewer.changed());
const red = plain.material({ colour: css("#d8483f"), values: { gloss: 0.6 } });

viewer.frames(({ aspect }) => ({
  draws: [{ mesh: "cube", material: red }],
  camera: camera.camera(aspect),
  light: STUDIO,
}));
```

Drag to turn, scroll to zoom, and drag with Shift or the right button to pan.

You add meshes, textures and shadings once, by name. Each frame then describes everything to draw, so:

- **Call `viewer.changed()`** when something in the frame changes. Nothing is drawn otherwise.
- **Never change a frame, or anything in it, after you pass it.** Materials, poses, weights and overlays are compared by
  reference, so make a new object or array instead.
- **Keep a texture's `data` as it is** until `await viewer.ready()` returns, because it is uploaded in parts.

| Task | Start with |
| :--- | :--- |
| Add a texture, or paint into one | `viewer.texture`, `viewer.texels` |
| Turn, zoom and pan | `controls`, or `orbit` for a camera of your own |
| Bend a skeleton, or set shape keys | `poses` and `morphs` of a frame |
| Find the part under the pointer | `viewer.pick`, and an `id` on each draw |
| Get a ray for a click, or put a label on a point | `viewer.ray`, `viewer.project` |
| Add an outline, bloom or a reflecting floor | `outline` and `finish` of a frame |
| Draw lines, dots or a heat map over a model | `over` of a frame |
| Save a picture | `viewer.capture` |
| Show one texture flat, by channel and mip level | `FlatViewer`, from `@tonewright/scena/flat` |
| Add everything again after the browser drops the WebGL context | `viewer.restored` |
| Free everything | `viewer.dispose`, and `dispose` of the `controls` |

Cameras and boxes are in Scena's space: right-handed, Z up, facing +Y. Matrices are column-major. Lights are fixed to the
camera, so they stay put as the model turns. The doc comments in [`frame.ts`](src/contract/frame.ts) and
[`viewer.ts`](src/viewer/viewer.ts) have the details, and your editor shows them.

<details>
<summary><strong>Write a shading</strong> · Two tones, with a ramp texture if there is one</summary>

`shade` returns a pixel's colour in linear light. A material sets the textures and values that the shading declares.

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
const ramp = new Uint8Array([0, 90, 230, 255].flatMap((grey) => [grey, grey, grey, 255]));
viewer.texture("soft", { format: "rgba8", width: 4, height: 1, srgb: false, data: ramp });

export const yellow = toon.material({ colour: css("#d9a33c"), textures: { ramp: "soft" }, values: { deep: css("#8c3b2a") } });
```

`viewer.shading(it)` adds a shading later, or replaces the one of the same name. If it does not compile, the error gives the
line in your GLSL and the old one stays. [SHADINGS](docs/SHADINGS.md) lists what a shading can read, and shows how to write a
layer: an effect, such as frost, that works over any shading.

</details>

<details>
<summary><strong>Send models from Rust</strong> · One payload the page reads without copying</summary>

[`scena-wire`](crates/scena-wire) writes meshes, shape keys and textures into one [payload](docs/WIRE.md). Add it with
`cargo add --git https://github.com/tonewright/scena scena-wire`. It needs Rust 1.88 or later.

```rust
use scena_wire::{Mesh, Payload, Space};

fn triangle() -> Result<Vec<u8>, scena_wire::Error> {
    let positions = [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]];
    let mut payload = Payload::new();
    payload.mesh("triangle", &Mesh::new(Space::GLTF, &positions, &[0, 1, 2]))?;
    payload.finish()
}
```

The page adds it to a viewer:

```ts
import type { Viewer } from "@tonewright/scena";
import { load, read } from "@tonewright/scena/wire";

export async function open(viewer: Viewer, url: string): Promise<void> {
  load(viewer, read(await (await fetch(url)).arrayBuffer()));
}
```

</details>

## Performance

| A character of 160,000 vertices in 44 parts | GPU time |
| :--- | ---: |
| Only a highlight changes | 0.46 to 0.50 ms |
| The camera turns | 0.60 to 0.69 ms |
| A new pose | 0.61 to 0.69 ms |
| A new shape key weight | 1.2 to 1.4 ms |

At 2568 × 1636 pixels on an NVIDIA RTX 4090, with shadow, occlusion, outline and bloom. No integrated GPU has been measured.
[Benchmarks](docs/BENCHMARKS.md) has loading times, memory and how to measure your own machine.

## Limits

- **It reads no model files.** You pass arrays. The playground's `.glb` reader is an example, not part of the library.
- **It plays no animations.** You pass the pose of each frame.
- **Transparent parts show a fine grain** close up. In return, you never sort them.
- **It is for one model or a few**, with no culling, instancing or environment maps. For a whole scene, use
  [three.js](https://threejs.org) or [Babylon.js](https://www.babylonjs.com).

## Project

[Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Credits](NOTICES.md)

Licensed under [GPL-3.0-or-later](LICENSE). A program you distribute with Scena in it must be under the GPL too.
