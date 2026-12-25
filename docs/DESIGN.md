# Scena's design

**Status:** partly built, 2026-12-25. What belongs in Scena, its layers, the choices it rests on with what each beat, and the steps ahead. Steps 1 and 2 stand.

## Scope

**Scena draws what it is told, in the look it is told.** A thing belongs when it is true of a model of any game.

| Scena's | Its caller's |
| :--- | :--- |
| Turning a mesh of any axes, hand and winding to one space | Reading a game's file, and knowing which space it keeps |
| Bones and shape keys applied | Which pose or key, and when |
| The passes round a surface: shadow, occlusion, outline, bloom, floor | The surface: each game's look is a shading its caller writes |
| Which texture a sampler reads, and in what format | Which texture is a normal map, and what its channels mean |
| Picking a draw, a ray, a point's place on screen | What a part is called, and what a click does |
| A payload's meshes, keys and textures | What else a payload carries: its own tags, handed on unread |

**The test for a new thing:** two games that share no engine would both want it, and it can be said without naming either.

## Layers

Each folder of `src` may import only from those before it, and `npm test` holds it.

| Layer | Holds |
| :--- | :--- |
| `math` | vectors, matrices, boxes |
| `colour`, `contract` | sRGB and linear light; the types a caller writes: mesh, texture, shading, frame |
| `camera`, `keys`, `glsl` | an orbit and its pointer; shape keys laid over a rest; what every shader shares |
| `gpu` | the context and what is bound in it; programs, textures, geometry, targets |
| `passes` | a file a pass, each drawing a `Stage`: a frame with every mesh stood and every draw worked out |
| `viewer` | the order of the passes; the canvas, its size, its frames; the public `Viewer` |

`shadings` holds looks and needs the contract alone, as a caller's would. `flat` and `wire` are entry points of their
own, so a page that wants neither does not load them.

## Decisions

1. **WebGL2, with no engine under it.** Every program that shows a page has it, and one format of shader serves them all.
   *Beat: WebGPU, which some of the web views a desktop program meets still lack; the seam for it is `gpu`, cut when it
   is needed. Beat: three.js, whose materials and scene graph would have to be worked round for a game's own shading.*
2. **Heavy things are held, light things are said.** Meshes, keys, textures and shadings are handed over once by name; a
   frame is said whole. *Beat: a scene graph, where what is on screen is the sum of every change made to it, and a caller
   keeps its state twice.*
3. **What changed is told by which object it is.** A frame and all it holds are never written again, so a comparison is
   one of references. The shadow and the relief are kept until what they are drawn from moves: the camera, the key light,
   a shape, a place, a run, the texture that cuts a part, the size. A material is sent when it is another object. *Beat: dirty flags, which a caller forgets to set.*
4. **A look is a function of what is there and one of how light meets it**, `surface` and `shade`; Scena writes the rest of the
   shader, and a compiler's complaint names the author's own line. A frame whose shadings call neither
   `reaches` nor `closed` draws neither pass. *Beat: a whole fragment shader from each look, where every look repeats the shadow, the coverage and
   the highlight, and a change of Scena's breaks them all.* A look that needs a pass of its own waits for step 5.
5. **A mesh keeps its numbers.** Its space is a matrix the vertex shader applies, not a copy of its arrays, and one that
   mirrors turns the winding and the tangents' hand with it.
6. **See-through is coverage.** Alpha becomes how many of a pixel's four samples are drawn, nudged across four pixels, so
   seventeen steps show and no draw is ever sorted. *Beat: sorting parts, which fails for hair and for a skirt round legs.*
7. **A frame waits for its shaders, and the page never does.** Until what a frame wears is compiled, the picture before it
   stays, or the look its shading names with `until`. A replaced shading is worn until its heir compiles. The frame is
   drawn again, unasked, once what stood in need not.
   What does hold the page is an upload: textures handed over all at once are copied all at once.
8. **The picture is linear light until the last pass**, in half floats and four samples. Alpha leaves the canvas
   multiplied, so the page behind shows through edges and glow. A page blends as sRGB, which darkens a veil: it is
   given what the light comes to over black. *Beat: being told the page's colour, which tints every edge where the page is
   a gradient.*
9. **Refused in words.** A mesh whose arrays disagree, a value a shading never declared, a format the GPU lacks: a
   `ScenaError` names the thing and the numbers. A mesh not held is only left out, as a model still arriving is ordinary, and
   `missing` lists it.
10. **No dependency at run time.** Development uses Vite, Vitest and Playwright's Chromium.
11. **A payload is laid as the GPU takes it** ([WIRE](WIRE.md)). *Beat: glTF, whose JSON and accessors are parsed and
    whose textures are PNG; right for a file to share, slow for a program talking to its own window.*
12. **A light stands with the eye.** A model is turned to be looked at, so its key stays where the viewer left it. A caller
    whose light stands in the world turns it by each frame's view. *Beat: a light in the world, which leaves the side turned
    to the eye dark.*

13. **Scena has no lighting style.** It knows normals, light, shadow, coverage and lines, and no word for a material. A
    game's look is its caller's file, one shading for each kind of material it has, and text they have in common is a
    string they share. *Beat: one large shader with a setting for each thing some game does, which grows with every game
    and is right for none.*
14. **What lies over any look is a layer**, written once and joined to a look as one shader. A layer changes the surface
    before light meets it, and the light after. Each name of a layer's is its own, by rewriting its text, and `facts` are
    the one thing a look tells it. Only a join that is asked for compiles. *Beat: a finish in each look, written again for
    each game. Beat: a pass over the finished picture, which has neither the surface nor the light, and costs the pixel
    twice. Beat: a node editor, whose graph is a second language for the same text.*
15. **A look may colour its own line**, by the texel, as some games keep a line's colour by region. It is one more function,
    with a program only where one is written. *Beat: a colour a draw, which cannot follow a region inside it.*

## Steps

1. **The library**: the contract, the passes, one plain look, the flat view, the payload. *Stands.*
2. **Tried without a program round it**: the playground, picture tests in a software renderer, a bench. *Stands.*
3. **Games' looks written as shadings.** Two games on two engines are written outside this repository; one is held to the
   picture of the program Scena came from. They asked for layers and the line's colour, and no more. Neither is yet held
   to pictures of its game.
4. **The program Scena came from draws with it**, and its own viewer is deleted.
5. **A look with passes of its own**, once two games' looks need one: hair over eyes, a stencilled brow, a blurred skin.
6. **An array of textures read as one**, where a mask picks among several and eleven are too few. A second game's
   materials keep one such picture a region; its look is written without them.

Wanted after those, in no order: soft cloth and jiggle fed as shape keys written each step, a clip's playback as a helper
beside `controls`, environment light, side-by-side views of one model in one context, WebGPU.
