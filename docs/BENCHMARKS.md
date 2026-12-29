# What Scena costs

**Status:** record, 2026-12-26. What a frame, loading a model, a pick and memory cost on one machine, and how to measure them on yours.

`npm run bench` draws a generated character on your GPU in Playwright's Chromium ([install it first](../CONTRIBUTING.md)). It
runs three times and prints one JSON record in milliseconds. `open` includes all runs. The other timings use the third run.
`reopen` and `held` are one
measurement each, and the rest are medians of 60. Page time is the time spent in the `draw` call. GPU time comes from the
GPU's timer query. A missing or disjoint GPU timer gives `null`.

The character has 160,000 vertices with eight bone slots each, two of them weighted, and 319,200 triangles in 44 parts with a
material each. It has 16 colour textures of 1024² and 4 normal maps of 512². It is drawn at 2568 by 1636 pixels with four
samples, with shadow, occlusion, outline, inner lines and bloom.

## 2026-12-25: the first version

One desktop with an NVIDIA RTX 4090, through Direct3D 11. Milliseconds, lowest to highest of four benchmark runs:

| Measured | Printed as | ms |
| :--- | :--- | ---: |
| The first picture, in a new browser | `open`, run 1 | 131 to 162 |
| The first picture, with shaders cached | `open`, runs 2 and 3 | 114 to 124 |
| The model added again to the same viewer | `reopen` | 48 to 65 |
| GPU, only the highlight changes | `highlight` | 0.46 to 0.50 |
| GPU, the camera turns | `orbit` | 0.60 to 0.69 |
| GPU, a new pose each frame | `pose` | 0.61 to 0.69 |
| GPU, a new shape key weight each frame, over a quarter of the mesh | `reshape` | 1.2 to 1.4 |
| A pick, until the result arrives | `pick`, `told` | 5.1 |

Page time is 0.2 to 0.3 ms per frame, or 0.7 to 0.8 ms when a shape key changes.

When the camera turns, drawing the surfaces takes a quarter of the frame, clearing and resolving four samples per pixel
another quarter, occlusion and its normals a fifth, and the shadow map a twentieth. The rest is the outline, inner lines,
bloom and the final pass. The option `scale: 1`, one pixel per CSS pixel, cuts the total by a third.

## 2026-12-26: textures uploaded in parts

The same machine. The longest the page is held while a model's textures are added, and the time until all are ready, in
milliseconds, for three real models. Medians of ten runs, the two versions taking turns:

| Textures | Held before | Held now | Ready before | Ready now |
| ---: | ---: | ---: | ---: | ---: |
| 36 MB | 31 | 6 | 31 | 67 |
| 46 MB | 31 | 5 | 31 | 111 |
| 61 MB | 57 | 5 | 57 | 134 |

The generated character has 71 MB of textures and is held 8 ms (`held`). It is dropped and added again in 100 to 103 ms
(`reopen`, which until this version replaced the textures instead). Its first picture takes 135 to 167 ms with shaders
cached.

## 2026-12-26: memory

The same machine. Graphics memory of the browser's GPU process, in MB above an empty page, as Windows counts it. Three real
models with 36 to 61 MB of textures, each drawn at 2568 by 1636 pixels for seven seconds, then left alone for four, then closed:

| | Before | Now |
| :--- | ---: | ---: |
| Drawing | 405 to 440 | 407 to 433 |
| Not drawing | 405 to 440 | 128 to 153 |
| Closed | 48 to 52 | 48 to 54 |

Of what an idle viewer keeps, the textures take 75 to 95 MB and the canvas most of the rest. Drawing takes the same time as
before. The first frame after a pause takes about 30 ms instead of 10, and holds the page for 3.

Deleted textures are given back only when something on the page is next drawn.

## Coverage and timing

The coverage attachment adds one byte per sample while drawing. At 2568 by 1636 with four
samples that is about 16 MiB before driver overhead. Only the half-float colour buffer
is resolved. The coverage attachment is discarded with depth and released on idle.

Timer queries are deleted even after an interrupted run. The benchmark stops on an
incomplete frame, a context loss while waiting or a query that takes longer than 15 seconds.
A missing timer or a disjoint clock still produces a null GPU time.

## Comparing

GPU clock speed varies with load: one row differed by two thirds between days. To compare two versions, alternate their runs.
No integrated GPU has been measured.

## Reading startup and tail timings

The three entries in `startup` correspond to the three `open` times. `setup` includes the viewer,
mesh and initial textures. `waiting` includes outstanding uploads and compilation through `ready()`.
`firstDraw` ends when the benchmark reads a pixel from the first picture. Setup and GPU work can overlap.

For highlight, orbit, pose and reshape, `pageP95` and `gpuP95` report the nearest-rank 95th percentile
of the same 60 frames as the medians. Compare repeated launches. The four-frame batches in this test
can queue more work than a viewer that draws once per animation frame.

## 2026-12-29 · Startup and mesh updates

Scena [428fac5](https://github.com/tonewright/scena/commit/428fac57b61cad7f6618c71262bbf149ee5637af),
Chromium 149, one RTX 4090, the generated model above. Four launches on each system alternated with the
previous build. Each column gives the median across the four launches, in milliseconds. Pose and reshape
show the median and p95 of GPU time over 60 frames per launch. Reshape changes a quarter of the vertices.

| System | First open | Reopen | Pose median / p95 | Reshape median / p95 |
| :--- | ---: | ---: | ---: | ---: |
| Windows, D3D11 | 332.3 | 108.3 | 0.775 / 2.665 | 1.280 / 1.735 |
| Ubuntu on WSL2, OpenGL over D3D12 | 584.2 | 101.8 | 0.830 / 3.550 | 1.290 / 4.175 |

Startup includes compilation and upload work. GPU queries can include queue delays and exclude presentation.
The two systems share hardware. These measurements do not predict frame rates on other GPUs.
