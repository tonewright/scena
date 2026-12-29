<h1 align="center">Scena</h1>

<p align="center">A WebGL 2 model viewer with custom shading for each part.</p>

<p align="center">
  <a href="https://github.com/tonewright/scena/actions/workflows/check.yml"><img src="https://github.com/tonewright/scena/actions/workflows/check.yml/badge.svg?branch=main&amp;event=push" alt="Check Scena"></a>
  <img src="https://img.shields.io/badge/WebGL-2-d9c08a?labelColor=161920" alt="WebGL 2">
  <img src="https://img.shields.io/badge/browser_dependencies-none-d9c08a?labelColor=161920" alt="No browser runtime dependencies">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--or--later-d9c08a?labelColor=161920" alt="GPL-3.0-or-later"></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#examples">Examples</a> ·
  <a href="docs/SHADINGS.md">Shadings</a> ·
  <a href="#performance">Performance</a> ·
  <a href="docs/DESIGN.md">Design</a>
</p>

![A wireframe fades into the shaded hand of Cadenza Body](docs/images/hand.png)

*A custom shading traces the triangles on the Cadenza Body hand.*

Scena draws textured models in a canvas. Pass meshes and textures as typed arrays, then choose the built-in
`plain` material or [write a shading](docs/SHADINGS.md) in GLSL. Both can appear in the same frame.

- **Inspect** a model with camera controls, picking, outlines and overlays. Use `FlatViewer` to inspect a single texture.
- **Animate** meshes with shape keys and up to eight bone weights per vertex. Each mesh declares its own coordinate system.
- **Light** the scene with shadows, ambient occlusion, exposure, filmic tone mapping and bloom.

The browser package has no runtime dependencies. The optional [Rust writer](docs/WIRE.md) sends meshes,
shape keys and textures to the viewer in one binary payload.

## Install

Use Node.js 22.18 or later, Git and a bundler such as [Vite](https://vite.dev).
Install the browser package from the Scena 0.1.0 tag on GitHub.

```sh
npm install "github:tonewright/scena#v0.1.0"
```

npm builds the TypeScript package during installation. If your project disables install scripts,
use the [prebuilt archive](https://github.com/tonewright/scena/releases/tag/v0.1.0) instead.

The browser needs ES2022, WebGL 2 and `EXT_color_buffer_float`. CI runs the rendering tests in Chromium
on Windows and Linux. The interface may change before 1.0.

### Try the playground

```sh
git clone --branch v0.1.0 https://github.com/tonewright/scena
cd scena
npm ci
npm run play
```

Open the printed address and drop a `.glb` or `.scna` file onto the page.

## Examples

Use this canvas in `index.html`. The code in `main.ts` draws a red cube you can rotate.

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

Drag to rotate, scroll to zoom and Shift-drag or right-drag to pan. Touch supports rotation only.

Register resources once. Each frame describes the whole view.

- Call `viewer.changed()` after an edit. Scena combines changes into one draw on the next animation frame.
- Use new objects for changed materials, poses, weights and overlays. Scena compares them by reference.
- Keep texture data intact until `await viewer.ready()` finishes. Large uploads span several frames.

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
| Release the viewer and its input handlers | `camera.dispose()`, then `viewer.dispose()` |

Cameras and boxes use right-handed coordinates with Z up and +Y forward. Matrices are column-major.
Light directions are camera-relative. See [Frame](src/contract/frame.ts) and [Viewer](src/viewer/viewer.ts).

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

Use `viewer.shading(toon)` to replace a shading by name. If compilation fails, Scena reports the GLSL line
and keeps the previous shading. See [Writing a shading](docs/SHADINGS.md) for layers and lighting inputs.

</details>

<details>
<summary><strong>Send models from Rust</strong> · One payload the page reads without copying</summary>

[`scena-wire`](crates/scena-wire) writes meshes, shape keys and textures into one [payload](docs/WIRE.md). Add it with
`cargo add --git https://github.com/tonewright/scena --tag v0.1.0 scena-wire`. It needs Rust 1.88 or later.

```rust
use scena_wire::{Mesh, Payload, Space};

fn triangle() -> Result<Vec<u8>, scena_wire::Error> {
    let positions = [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]];
    let mut payload = Payload::new();
    payload.mesh("triangle", &Mesh::new(Space::GLTF, &positions, &[0, 1, 2]))?;
    payload.finish()
}
```

The page reads the buffer and adds its resources to a viewer.

```ts
import type { Viewer } from "@tonewright/scena";
import { load, read } from "@tonewright/scena/wire";

export async function open(viewer: Viewer, url: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Model request failed with HTTP ${response.status}.`);
  load(viewer, read(await response.arrayBuffer()));
  await viewer.ready();
}
```

</details>

## Performance

For a generated model with 160,000 vertices in 44 draws, a new pose took 0.775 ms of median GPU time
on Windows and 0.830 ms on Ubuntu under WSL2. Both used the same RTX 4090 at 2568 × 1636.
These timings exclude presentation. See [benchmarks](docs/BENCHMARKS.md) for startup, variation and test conditions.

## Limits

- The host loads model files and supplies each pose. The playground includes a sample `.glb` reader.
- Transparent surfaces can show fine grain at close range. They need no draw sorting.
- Scena targets one model or a small group. It has no scene culling, instancing or environment maps.

## Project

[Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Notices](NOTICES.md)

Licensed under [GPL-3.0-or-later](LICENSE).
