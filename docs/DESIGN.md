# Scena's design

**Status:** built, 2026-12-29. What belongs in Scena, its source folders, and its decisions with the alternatives rejected. The [roadmap](../ROADMAP.md) has what may come next.

## Scope

A feature belongs in Scena if it applies to models of any game.

| Scena does | The caller does |
| :--- | :--- |
| Converts a mesh's axes, handedness and winding to one space | Reads a game's file and states its space |
| Applies bones and shape keys | Chooses the pose and the weights |
| Draws shadow, occlusion, outline, bloom and floor | Writes the surface: each game's shading |
| Binds textures and decodes their format | Knows which texture is a normal map and what its channels mean |
| Picks a draw, casts a ray, projects a point | Names a part and handles a click |
| Reads a payload's meshes, keys and textures | Puts its own data in a payload, which Scena returns unread |

**Test for a new feature:** two games on unrelated engines would both use it, and it can be described without naming either.

## Source folders

Each folder of `src` may import only from folders above it in this table. The exact list is `FOLDERS` in
`tests/rules.test.ts`, which `npm test` checks.

| Folder | Contains |
| :--- | :--- |
| `math` | vectors, matrices, boxes |
| `contract` | the types a caller writes: mesh, texture, shading, frame |
| `colour` | sRGB and linear light |
| `camera`, `keys`, `glsl` | the orbit camera and its pointer controls; applying shape keys; GLSL shared by every shader |
| `gpu` | the WebGL context and its bindings; programs, textures, geometry, render targets |
| `passes` | one file per pass. Each draws a `Stage`: a frame with its meshes posed and its draws resolved |
| `viewer` | the order of the passes; the canvas, its size and its redraws; the public `Viewer` |

`shadings` holds the built-in shading and imports only `contract`, as a caller's shading would. `flat` and `wire` are
separate entry points, loaded only when imported.

## Decisions

1. **WebGL2, without an engine.** Browsers and desktop web views support it. *Rejected: WebGPU, which some desktop web views
   lack; an interface for it would go in `gpu`, and none is written yet. Rejected: three.js, whose materials and scene graph
   would have to be worked around to use a game's own shading.*
2. **Resources are added once; each frame is described in full.** Meshes, keys, textures and shadings are added by name.
   *Rejected: a scene graph, where the picture depends on every earlier change and the caller keeps its state twice.*
3. **Changes are detected by reference.** A caller does not modify a frame or anything in it. The shadow map and occlusion
   are redrawn only when something they are drawn from changes: the camera, a mesh's shape, pose or transform, shadow
   eligibility, a triangle range, a cutout or the canvas size. A change to the key direction invalidates only the shadow
   map. A material is uploaded only when it is a new object. *Rejected:
   dirty flags, which callers forget to set.*
4. **A shading is two functions**: `surface` describes the surface and `shade` lights it. Scena writes the rest of the
   shader, and compiler errors give the line in the author's text. *Rejected: a full fragment shader per shading, which
   would repeat the shadow, coverage and highlight code and break when Scena changes.* A shading that needs its own pass is
   not supported yet.
5. **A mesh keeps its own axes.** The vertex shader applies the mesh's space as a matrix. If that matrix mirrors, the winding
   and the tangents' handedness are flipped too.
6. **Transparency uses multisample coverage.** Alpha sets how many of a pixel's four samples are drawn. Dithering over 2 by 2
   pixels gives 17 steps, and no draw needs sorting. Output zero supplies alpha to coverage. Output one writes
   linear colour and zero alpha to every covered sample. Its clear alpha is one, so resolved alpha counts empty
   samples. The R8 attachment at zero is discarded. Choose a sample count supported by all attachments.
   With single-sample storage the shader compares coverage to a spatial threshold instead.
   *Rejected: sorting parts, which fails for overlapping surfaces, and blending away alpha in the colour buffer,
   which produced different RGB values on repeated multisampled draws.*
7. **A frame waits for its shaders and textures without blocking the page.** Until they are ready, the previous picture
   stays, or the shading named by `until` is used. The frame is drawn again when they are. Two things still block: compiling
   in a browser without `KHR_parallel_shader_compile`, and uploading meshes.
8. **Colour stays linear until the last pass**, in half-float buffers with up to four samples. The canvas output is
   premultiplied, so the page shows through edges and bloom. Browsers blend the canvas with the page in sRGB, which makes
   transparent areas too dark. Scena corrects for this as if the page were black. *Rejected: asking for the page's colour,
   which tints edges when the background is a gradient.*
9. **Errors are explained.** Arrays of the wrong length, an undeclared value or a format the GPU lacks throw a `ScenaError`
   with the name and the numbers. A missing mesh is only skipped, because models often arrive late; `missing` lists it.
10. **No dependency at run time.** Development uses Vite, Vitest and Playwright's Chromium.
11. **The payload matches the GPU's layout** ([WIRE](WIRE.md)). *Rejected: glTF, which needs its JSON and accessors parsed
    and its PNG textures decoded.*
12. **Lights are fixed to the camera.** People turn the model to look at it, so the light stays where it was on screen. A
    caller that wants a light fixed in the world transforms it by each frame's view matrix. *Rejected: world-fixed lights by
    default, which leave the side facing the camera dark.*
13. **Shading belongs to the caller.** `plain` is included as a basic shading and an example. Scena provides normals,
    lights, shadow, coverage and outlines, and has no material types. A caller writes one shading per kind of material and
    shares GLSL between them as strings. *Rejected: one large shader with an option for each game's features, which grows
    with every game and fits none.*
14. **An effect over any shading is a layer**, compiled with the shading into one shader. A layer can change the surface
    before lighting and the colour after it. Scena renames a layer's identifiers so they cannot clash; only `facts` are
    shared. A combination compiles only when it is added. *Rejected: writing the effect into each game's shading. Rejected: a
    pass over the finished picture, which has neither surface nor light and shades each pixel twice. Rejected: a node editor,
    a second way to write the same GLSL.*
15. **A shading can colour its outline per pixel**, because some games store outline colour by region. It is an optional
    function, and a shading without it uses the shared outline program. *Rejected: a colour per draw, which cannot vary
    inside a draw.*
16. **Large textures are uploaded in parts, read where the caller holds them.** Each part is at most 8 MB, and the next one
    waits until the GPU has taken the last. The caller keeps `data` unchanged until `ready()` resolves. A replacement is
    uploaded at once, because one replaced on every frame would otherwise never be drawn. *Rejected: copying `data` first,
    which held the page 17 to 27 ms on real models. Rejected: a part per timer tick without waiting for the GPU, which held
    it 23 ms when the GPU fell behind. Rejected: a worker, which needs its own WebGL context.*
17. **A viewer that is not drawing frees what it can make again.** The buffers a picture is drawn in take about 60 bytes per
    pixel, more than most models. They are freed after two seconds without a frame, or at once when the page is hidden. The
    next frame makes them again and [takes longer](BENCHMARKS.md#2026-12-26-memory). The flat viewer keeps 64 MB of the sheets shown before, for 30
    seconds. *Rejected: drawing the picture in strips to need a quarter of the multisampled buffer, because every draw is
    repeated for each strip and a frame took two to four times as long. Rejected: a method the caller must call, which is
    forgotten.*
18. **Shadings can query visible depth.** [Silhouettes and contacts](SHADINGS.md) read the relief pass's depth.
    The frame uses one texture unit for either depth or texture inspection. These views are mutually exclusive.
    *Rejected: an extra depth pass or another sampler, which would reduce the number of textures a material can use.*
    The normal buffer marks non-casters in alpha. When occlusion runs it carries the mark in a second channel.
    A target with that channel costs one extra byte per pixel and stays allocated until resize or release.
    This keeps visible surfaces in the silhouette without letting them cast contact shadows.
    Each contact step interpolates four hit weights. Blending raw depths would invent surfaces across gaps.
    Soft inner lines average crease strengths at the pixel and its four neighbours. Testing depth and normals
    before averaging keeps gaps intact. Blurring the finished image would soften texture detail and change coverage.
19. **Exposure and colour balance belong to the frame.** Multiply linear RGB by `2 ** exposure` and the three
    `balance` factors before the bloom threshold and the tone curve. The blur stores scene values so bright exposures
    stay within the buffer's range. The last pass applies the multiplier once to the combined light, including
    reflections. Heat maps receive the same finish. Line overlays and `Frame.show` views skip it.
    *Rejected: adjusting individual lights, which misses emissive surfaces, and grading the canvas, which cannot recover clipped highlights or change bloom.*
20. **The filmic curve and soft bloom are independent choices.** `tone: "filmic"` bends the darkest values toward
    black while keeping middle grey close to 18%. Above the linear part, a smooth curve approaches white. Retaining
    some of the original RGB ratios keeps a bright colour from losing its tint too early. The default curve and
    `tone: false` keep their previous meaning. *Rejected: making the curve global, which changes inspection views.*
21. **Bloom can start gradually.** A positive `bloom.knee` replaces the corner at the threshold with a quadratic
    transition extending one knee to either side. Both are measured in exposed linear luminance. At the threshold
    a quarter of the knee contributes to bloom. Sixteen bilinear samples cover each reduced pixel before blur,
    each with its own threshold test. Zero keeps the original centre sample. *Rejected: thresholding the average,
    which loses narrow highlights. A full-resolution bloom target would add another pass and buffer.*
22. **The key light rotates the shadow grid along the shortest arc from camera +Z.** This avoids a sudden
    change of reference axis near overhead lights. At exactly -Z the arc is ambiguous and the grid uses camera
    right. Light paths close to that direction can still rotate the grid quickly. A frame remains independent
    of previous views. The 2048-square map resolves narrow casters. Sixteen bilinear depth comparisons apply
    a seven-texel tent filter per axis. *Rejected: relying on a lower resolution with a wider filter, which
    softens the penumbra but still lets individual caster texels appear and disappear as the light moves.*
23. **Two optional screen roles share the relief pass.** When a shading requests hidden details and both
    roles occur, draw ordinary and detail surfaces into the usual depth and normals plus an R8 mask. Draw
    foreground surfaces last with mask writes off. Only a visible foreground over a marked nearest surface
    qualifies. The occlusion target grows to RGBA8 to carry the result, for four extra bytes per pixel over
    unmasked R8 occlusion including the mask. No material sampler is lost. Changing a role invalidates relief.
    Store visible and hidden detail in separate channels. A point lookup checks the hidden surface. Bilinear
    reads of visible coverage in mirrored pairs give the same response on either side of a narrow strip.
    *Rejected: sorting translucent draws by object centre, which fails on intersecting surfaces. A separate
    shaded colour buffer would repeat lighting and add a texture binding.*
24. **Perspective outlines follow the projected normal in pixel space.** The offset fades as its direction
    becomes undefined. Existing outlines keep their original projection. *Rejected: a blur after the surface
    pass, which also changes texture detail and leaves the direction unstable.*
25. **Optional edge smoothing runs in the finish pass.** With `finish.smoothEdges`, compare display brightness on
    both axes and check the diagonals where both axes vary. Blend toward the quieter axis only at discontinuities.
    The brightness filter reads up to eight neighbours, reusing the centre's bloom. Clamp display light before blending so
    a bright point cannot bleach its neighbours. At fractional render scales, partial coverage can show the 2 by 2 dither
    pattern when the canvas resamples it. For nonempty pixels, take four additional bilinear samples to compare
    overlapping periods. Rescale premultiplied colour and alpha together only where their means agree.
    Skip sparse areas, where some phases would be empty. Over another layer the pattern may appear
    in colour alone. For a small colour difference, check for repetition two pixels away in four
    directions before blending. This can soften repeating texture detail at the same frequency.
    Scale means buffer pixels per CSS pixel, independent of desktop scaling. This keeps captures reproducible
    across displays. The compositor can still resample a canvas at fractional display scaling.
    Inspection views bypass both filters. Smoothing defaults to off. *Rejected: accumulating previous frames, which
    needs motion information and can leave trails when the caller edits the model.*
26. **Errors travel to the caller.** Handle a `ScenaError` by its `code`. The message may include resource names and
    compiler output. Its JSON record contains `level`, `source`, `code` and the first line of `message` (up to 160
    characters). Only a shader failure unobserved by a pending `ready()` is logged automatically, once per failure.
    A weak set tracks reported errors without keeping replaced programs' diagnostics alive. *Rejected: logging
    every throw, which duplicates host reports, and parsing messages, which vary by driver.*
