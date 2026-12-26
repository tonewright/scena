# Scena's design

**Status:** partly built, 2026-12-26. What belongs in Scena, its layers, its decisions with the alternatives rejected, and planned work. Steps 1 to 4 are done.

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

## Layers

Each folder of `src` may import only from folders above it in this table. The exact list is `LAYERS` in
`tests/rules.test.ts`, which `npm test` checks.

| Layer | Contains |
| :--- | :--- |
| `math` | vectors, matrices, boxes |
| `colour`, `contract` | sRGB and linear light; the types a caller writes: mesh, texture, shading, frame |
| `camera`, `keys`, `glsl` | the orbit camera and its pointer controls; applying shape keys; GLSL shared by every shader |
| `gpu` | the WebGL context and its bindings; programs, textures, geometry, render targets |
| `passes` | one file per pass. Each draws a `Stage`: a frame with its meshes posed and its draws resolved |
| `viewer` | the order of the passes; the canvas, its size and its redraws; the public `Viewer` |

`shadings` holds the built-in shading and imports only `contract`, as a caller's shading would. `flat` and `wire` are separate
entry points, loaded only when imported.

## Decisions

1. **WebGL2, without an engine.** Browsers and desktop web views support it. *Rejected: WebGPU, which some desktop web views
   lack; an interface for it would go in `gpu`, and none is written yet. Rejected: three.js, whose materials and scene graph
   would have to be worked around to use a game's own shading.*
2. **Resources are added once; each frame is described in full.** Meshes, keys, textures and shadings are added by name.
   *Rejected: a scene graph, where the picture depends on every earlier change and the caller keeps its state twice.*
3. **Changes are detected by reference.** A caller does not modify a frame or anything in it. The shadow map and occlusion are
   redrawn only when something they are drawn from changes: the camera, the key light, a mesh's shape, pose or transform, a
   triangle range, a cutout or the canvas size. A material is uploaded only when it is a new object. *Rejected: dirty flags,
   which callers forget to set.*
4. **A shading is two functions**: `surface` describes the surface and `shade` lights it. Scena writes the rest of the shader,
   and compiler errors give the line in the author's text. The shadow pass is skipped if no shading in the frame calls
   `reaches`. The occlusion pass is skipped if none calls `closed` and the outline draws no inner lines, which come from the
   same pass. *Rejected: a full fragment shader per shading, which would repeat the shadow, coverage and highlight code and
   break when Scena changes.* A shading that needs its own pass waits for step 5.
5. **Mesh arrays are not converted.** The vertex shader applies the mesh's space as a matrix. If that matrix mirrors, the
   winding and the tangents' handedness are flipped too.
6. **Transparency uses multisample coverage.** Alpha sets how many of a pixel's four samples are drawn. Dithering over 2 by 2
   pixels gives 17 steps, and no draw needs sorting. *Rejected: sorting parts, which fails for hair and for a skirt around
   legs.*
7. **A frame waits for its shaders without blocking the page.** Until they compile, the previous picture stays, or the shading
   named by `until` is used. A replaced shading stays in use until the new one compiles, and the frame is then drawn again
   automatically. Two things do block: a browser without `KHR_parallel_shader_compile` finishes one program at a time, and
   textures passed together are copied together.
8. **Colour stays linear until the last pass**, in half-float buffers with up to four samples. The canvas output is
   premultiplied, so the page shows through edges and bloom. Browsers blend in sRGB, which would darken transparent areas, so
   Scena outputs the colour the light would have over black. *Rejected: asking for the page's colour, which tints edges when
   the background is a gradient.*
9. **Errors are explained.** Arrays of the wrong length, an undeclared value or a format the GPU lacks throw a `ScenaError`
   with the name and the numbers. A missing mesh is only skipped, because models often arrive late; `missing` lists it.
10. **No dependency at run time.** Development uses Vite, Vitest and Playwright's Chromium.
11. **The payload matches the GPU's layout** ([WIRE](WIRE.md)). *Rejected: glTF, which needs its JSON and accessors parsed and
    its PNG textures decoded. It suits shared files; it is slow between a program and its own window.*
12. **Lights are fixed to the camera.** People turn the model to look at it, so the light stays where it was on screen. A
    caller that wants a light fixed in the world transforms it by each frame's view matrix. *Rejected: world-fixed lights by
    default, which leave the side facing the camera dark.*
13. **Scena has no built-in lighting style.** It provides normals, lights, shadow, coverage and outlines, and has no material
    types. A caller writes one shading per kind of material and shares GLSL between them as strings. *Rejected: one large
    shader with an option for each game's features, which grows with every game and fits none.*
14. **An effect over any shading is a layer**, compiled with the shading into one shader. A layer can change the surface
    before lighting and the colour after it. Scena renames a layer's identifiers so they cannot clash; only `facts` are
    shared. A combination compiles only when it is added. *Rejected: writing the effect into each game's shading. Rejected: a
    pass over the finished picture, which has neither surface nor light and shades each pixel twice. Rejected: a node editor,
    a second way to write the same GLSL.*
15. **A shading can colour its outline per pixel**, because some games store outline colour by region. It is an optional
    function, and a shading without it uses the shared outline program. *Rejected: a colour per draw, which cannot vary inside
    a draw.*

## Plan

1. **The library**: the interface, the passes, one built-in shading, the flat view, the payload. *Done.*
2. **Tested on its own**: a playground, picture tests in a software renderer, and a benchmark. *Done.*
3. **Real games' shading, tried outside this repository.** Shadings for two games on two engines needed layers and a per-pixel
   outline colour, which were added. The results have not been compared with the games. *Done.*
4. **Used by a program.** Timbre, a mod manager, draws its models with Scena. That version is not released yet. *Done.*
5. **Shadings with their own passes**, once two games need one: hair drawn over eyes, stencilled eyebrows, blurred skin.
6. **Texture arrays**, for materials whose mask picks among more textures than the 11 a shading may read.

Also wanted, in no order: cloth and soft-body motion written as shape keys each step, an animation helper beside `controls`,
environment light, several views of one model in one context, WebGPU.
