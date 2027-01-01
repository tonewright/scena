# Scena’s design

**Status:** built, 2027-01-01. Renderer scope, source layout and design trade-offs.

## Scope

Scena draws a model or a small group of models in a WebGL 2 canvas. The browser library has
no runtime dependencies. The host owns the model’s meaning and the application state.

| Scena | Host |
| --- | --- |
| Converts axes, handedness and winding | Decodes files and declares each mesh’s coordinate system |
| Applies bones and shape keys | Supplies the pose and weights |
| Binds textures and renders shadows, outlines and bloom | Interprets texture channels and chooses a shading |
| Picks draws and projects points | Assigns IDs and handles interaction |
| Reads the [wire format](WIRE.md) | Writes model data and interprets custom entries |

A reusable renderer feature should apply across unrelated engines. Put model-specific
behaviour in a [shading or layer](SHADINGS.md).

## Source folders

[Import checks](../tests/rules.test.ts) enforce the dependencies between folders in `src`.

| Folder | Responsibility |
| --- | --- |
| `math`, `colour` | Vectors, matrices, bounds and colour conversion |
| `contract` | Public mesh, texture, shading and frame types |
| `camera`, `keys` | Orbit controls and shape key evaluation |
| `glsl`, `shadings` | Shared GLSL and the built-in `plain` shading |
| `gpu` | WebGL context, programs, textures, geometry and render targets |
| `passes` | Individual rendering passes over the posed geometry and resolved draws |
| `viewer` | Canvas sizing, resource registration, pass order and redraws |
| `flat`, `wire` | Separate entry points for texture inspection and payload decoding |

## Drawing in a worker

Give the canvas a CSS size independent of its drawing buffer. Use a fresh canvas
with no context. Bundle the following entry point as a dedicated worker with
the same version of Scena as the page.

```ts
import { serveViewer } from "@tonewright/scena";
serveViewer();
```

On the page, choose the renderer before transferring the visible canvas.

```ts
import { Viewer, WorkerViewer } from "@tonewright/scena";
const spawn = () => new Worker(new URL("./drawing.worker.ts", import.meta.url), { type: "module" });
const supported = WorkerViewer.supported(spawn);
async function start(canvas: HTMLCanvasElement) {
  return await supported
    ? new WorkerViewer(canvas, spawn(), error => console.error(error.code))
    : new Viewer(canvas);
}
```

The probe tries WebGL 2 on a disposable transferred canvas. It returns false when
unavailable or after five seconds. A transferred canvas cannot be reused, even
after failure. Dispose the viewer to terminate its worker. Pending reads reject
with `DISPOSED`. An asynchronous upload failure stops the viewer and reports its
Scena error through the callback. A broken worker reports `WORKER_FAILED`.

Use `frames`, `changed` and `drawn` to present. The page measures CSS pixels and
samples the latest frame after the previous submission is acknowledged. Acknowledgement
does not measure display refresh. Unchanged frame fields keep their identity on
the worker. Meshes, shape keys and textures travel as copies of the supplied array
ranges so the page retains its sources for `restored`. Framing boxes stay synchronous.
Picking and captures return promises. Use a page viewer for synchronous drawing,
projection, rays or texel painting.

Both viewers accept a temporary frame in `capture(frame)`. The renderer queues
readback and restores the previous draw without announcing a new frame.
A paused worker source can still capture its last submission without advancing
the frame loop. Restoring a nonzero size resumes drawing even at the previous size.
For a worker that owns its own scene, construct `Viewer` with an `OffscreenCanvas`
and call `resize(width, height)` in whole CSS pixels before drawing and on each
resize. Either dimension may be zero to suspend drawing.

## Camera input

The [orbit controls](../src/camera/controls.ts) zoom immediately by default.
Set `smoothZoom` to a function returning true to ease wheel input over 180 ms.
The controls read this preference during motion. Wheel steps accumulate in log distance
so magnification changes by the same ratio at every scale. Reversing starts from the
visible distance. Dragging, focusing or assigning an orbit cancels the pending zoom.

## Frames and resources

Register meshes, textures, keys and shadings by name. Each [frame](../src/contract/frame.ts)
describes the complete view. This keeps scene state in one place and avoids replaying
edits to a second scene graph.

Scena compares inputs by reference. Replace changed values and reuse everything else.
Mutating a pose or material in place can leave cached results stale. Changes to geometry
or coverage can invalidate both shadows and occlusion. Turning the key light invalidates
the shadow map alone.

- **Uploads.** Large new textures upload in chunks to keep the page responsive.
  Keep their buffers intact until `viewer.ready()` resolves. Replacements upload immediately
  so repeated edits cannot starve the display. Mesh uploads are synchronous.
- **Compilation.** The viewer can use the shading named by `until` while a program compiles.
  Otherwise the frame waits. Replacing a shading keeps the previous program available.
  Compilation can block when the browser lacks `KHR_parallel_shader_compile`.
- **Idle memory.** After two seconds without a frame, or when the page becomes hidden,
  the viewer frees temporary render targets. The next draw recreates them. `FlatViewer`
  caches up to 64 MiB of previous textures and has a 30-second idle timeout.
- **Context loss.** Register a `viewer.restored` callback to reload meshes and textures.
  Scena retains shading definitions.

## Geometry and lighting

The vertex shader converts each mesh into Scena’s right-handed space with Z up and +Y
forward. A mirrored transform also flips winding and tangent handedness. Use a perspective
camera for depth-based effects. Light directions stay fixed on screen as the camera moves.
For world-fixed lighting, transform directions by the view matrix each frame.

A shading can change the surface, light it and colour its outline. Layers compile into
the same shader so they can use surface data without another pass. A shading cannot
schedule its own render pass. Scena supplies shared coverage, light and depth operations.

The key light uses a 2048 × 2048 shadow map with a seven-texel tent filter. The grid
rotates along the shortest arc from camera +Z to the key. This avoids an abrupt axis
switch near overhead light. Near −Z the grid can still rotate quickly.

The relief pass provides visible depth and normals for occlusion, silhouettes, contact
shadows and inner lines. It marks non-casters so they still define a silhouette.
Interpolating hit weights preserves gaps that interpolating raw depths would fill.

When both [screen roles](SHADINGS.md#screen-queries) are present and a shading requests
hidden detail, Scena records the nearest ordinary or detail surface before drawing the
foreground. The mask and expanded occlusion target together add four bytes per pixel
over single-channel occlusion. This avoids an extra shaded pass and texture binding.

## Coverage and outlines

Sorting transparent parts fails when they intersect. Scena uses alpha to select covered
samples, with up to four samples per pixel. A 2 × 2 dither pattern gives 17 coverage
levels at four samples. Single-sample targets use a spatial threshold. Fine patterns
can remain visible on overlapping layers.

Surface shaders have one colour output. This avoids a second output layout that can
force a driver to compile another shader on the first draw. For multisampling, the
stencil marks samples that pass depth and coverage. One full-screen pass zeros their
remaining transmittance and consumes the marks before sheer surfaces use the stencil.
It leaves RGB untouched and saves a separate mask attachment.

For a sheer surface over an opaque object, set `composite: "over"` on its material.
Scena uploads changed materials together per shading, including those for sheets.
It draws sheets after ordinary surfaces in the order supplied, inner to outer.
A depth pass marks samples won by the nearest nonempty fragment of each draw.
The blend pass consumes each stencil mark once, so coincident triangles cannot
apply coverage twice. Earlier surfaces keep exact depth ties. This costs a second
draw and avoids stippling or double opacity on the two sides of a closed mesh.
Sheets receive lighting and stay pickable. They contribute no shadow, relief or
outline. Separate intersecting sheets still require a consistent draw order.

Perspective outlines follow the projected normal and fade where its direction becomes
undefined. Soft inner lines average crease strengths after testing depth and normals,
preserving gaps and texture detail.

## Frame finish

Colour stays linear in half-float buffers until the final pass. The canvas uses
premultiplied alpha. Scena assumes a black background when compensating for sRGB
compositing, so transparent edges can vary with the page background.

1. `finish.exposure` scales light by two raised to the exposure in stops. `balance`
   multiplies the RGB channels. The same grading applies to emissive surfaces and reflections.
2. Bloom uses exposed linear luminance. A positive `bloom.knee` softens the threshold
   and tests 16 bilinear samples per reduced pixel to retain narrow highlights.
   Zero uses the centre sample.
3. `tone: "filmic"` softens shadows and rolls highlights toward white. Tone mapping
   and bloom can be configured independently.
4. `finish.smoothEdges` softens interior steps and reduces repeating coverage patterns
   at fractional render scales. It can soften fine texture detail. The filter defaults
   to off and uses only the current frame to avoid trails after edits.

Inspection views bypass the finish. Heat maps receive the finish and line overlays skip it.

## Errors

Use `viewer.missing(frame)` to check resource names. A missing mesh skips its draw,
a missing texture acts as an unset binding and a missing shading causes an error.

Handle [`ScenaError`](../src/contract/error.ts) by `code`. Messages can include resource
names and driver diagnostics. JSON serialisation keeps `level`, `source`, `code` and up
to 160 characters of the first message line. Scena logs a shader failure once if
no pending `ready()` observes it.
