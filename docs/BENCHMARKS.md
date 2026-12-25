# How fast Scena is

**Status:** record, 2026-12-25. What a frame, an open and a pick cost, beside the viewer Scena came from, and how that was measured.

`npm run bench` draws a made character on this machine's GPU in Playwright's Chromium and prints the medians of 60
frames, from the third of three runs. The page's time is that of the call that draws; the GPU's is its own timer's.

The character has 160,000 vertices of eight bones, 319,200 triangles in 44 parts with a material each, 16 colour textures
of 1024² and 4 normal maps of 512², at 2568 by 1636 pixels with four samples, with shadow, occlusion, outline, inner
lines and bloom.

## 2026-12-25: the first version, beside the viewer it came from

One desktop with an NVIDIA RTX 4090, through Direct3D 11, the two benched in turn four times. Milliseconds; both draw the
same mesh and textures by the same shading, `plain`'s, written for each. The viewer before is another repository's, so its
columns cannot be made again from this one.

| | The viewer before | Scena |
| :--- | ---: | ---: |
| The first picture in a new browser | 250 to 268 | 131 to 162 |
| The first picture, its shaders cached | 183 to 189 | 114 to 124 |
| Another model in the same viewer | 117 to 135 | 48 to 65 |
| A highlight moved, nothing else: the GPU | 0.46 to 0.48 | 0.46 to 0.50 |
| The camera turned: the GPU | not measured | 0.60 to 0.69 |
| Another pose each frame: the GPU | 0.66 to 0.69 | 0.61 to 0.69 |
| A shape key's weight each frame, over a quarter of the mesh: the GPU | 1.2 to 1.6 | 1.2 to 1.4 |
| A pick, until it is told | 5.0 to 5.2 | 5.1 |

The page's time is 0.2 to 0.3 for a frame and 0.7 to 0.8 for one that lays a shape key, in both. So Scena opens faster,
and a frame costs what it did.

Where a frame's time goes, by a reviewer's own timers, the camera turning: the surface a quarter, clearing and resolving
four samples a pixel another quarter, occlusion and the normals under it a fifth, the shadow map a twentieth. `scale: 1`
takes a third off the whole.

The GPU's clock follows its load, so one row has differed by two thirds between days: compare only what was run in turn. A
fast GPU hides what an integrated one would show, and none has been measured.
