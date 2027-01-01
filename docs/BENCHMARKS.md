# Scena benchmarks

**Status:** record, 2027-01-01. How to measure startup, rendering and picking on a generated model.

[Install Chromium](../CONTRIBUTING.md) and run `npm run bench`. The command prints a JSON
report with timings in milliseconds. Check `gpu` and `drawn` for the renderer and buffer size.

The [scene](../bench/model.ts) has 160,000 vertices, 319,200 triangles and 44 draws.
Each vertex has eight bone slots, two weighted. The scene uses sixteen 1024² colour
textures and four 512² normal maps, with shadows, occlusion, outlines, inner lines and bloom.

## Reading the report

The runner measures three loads. `open` and `startup` include all three.
Other fields describe the third run.

| Field | Measurement |
| --- | --- |
| `open` | Time from viewer creation through the first draw and a one-pixel readback |
| `startup` | `setup` creates the viewer and registers resources. `waiting` covers remaining work through `ready()`. `firstDraw` includes readback. |
| `reopen` | Time to reload and draw the model in the existing viewer after dropping it |
| `held` | Longest pause on the page while reloading resources |
| `highlight`, `orbit`, `pose`, `reshape` | Changing the highlighted part, camera, skeleton or shape key |
| `pick` | Median time to request a pick (`page`) and receive the result (`told`) |

Each rendering case measures 60 frames. `page` and `gpu` give medians. `pageP95` and
`gpuP95` give nearest-rank 95th percentiles. Page time includes frame construction
and submission. A missing or disjoint GPU timer produces `null`. A lost context,
incomplete draw or query timeout stops the run.

## Comparing

Alternate revisions on the same machine and repeat launches. Match the renderer,
browser, buffer size and sample count. Four-frame batches can include queue delays.
The timings exclude display presentation and cannot predict interactive frame rates.

## 2026-12-29 · Startup and mesh updates

Scena [428fac5](https://github.com/tonewright/scena/commit/428fac57b61cad7f6618c71262bbf149ee5637af)
ran in Chromium 149 at 2568 × 1636 with four samples. Both systems used the same RTX 4090.

Each cell reports the median across four launches in milliseconds, alternating with the previous
build. Pose and reshape show the GPU median and p95 over 60 frames per launch. Reshape changes
a quarter of the vertices.

| System | First open | Reopen | Pose median / p95 | Reshape median / p95 |
| :--- | ---: | ---: | ---: | ---: |
| Windows, D3D11 | 332.3 | 108.3 | 0.775 / 2.665 | 1.280 / 1.735 |
| Ubuntu on WSL2, OpenGL over D3D12 | 584.2 | 101.8 | 0.830 / 3.550 | 1.290 / 4.175 |

## 2027-01-01 · First draw with one surface output

Four launches per revision in paired, alternating order used the generated scene
at 2568 × 1636 on Windows with Chromium, ANGLE D3D11 and an RTX 4090.
The two-output baseline used revision `afac5a8`. The single-output finisher uses
a stencil pass to clear alpha on covered samples. The table gives medians across
launches in milliseconds. First draw includes the readback on the first open.

| Surface outputs | First open | First draw | Reopen | Orbit GPU median / p95 | Pose GPU median / p95 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Two | 222.2 | 93.1 | 86.0 | 0.680 / 2.010 | 0.690 / 2.135 |
| One | 137.6 | 17.7 | 84.2 | 0.680 / 2.180 | 0.685 / 1.625 |

First draw improved on this host. Median orbit cost held steady while orbit p95
increased by 0.17 ms. These timings include driver caching and host variability.
