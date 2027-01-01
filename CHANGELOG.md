# Changelog

Changes for programs that use Scena, newest first.

## Unreleased

- Reduce first-draw stalls on Direct3D by keeping a single surface colour output.
- Draw in a dedicated worker with `WorkerViewer` and `serveViewer`, or size an offscreen `Viewer` explicitly.
- Capture a temporary frame without replacing the visible view.
- Orbit controls accept a `smoothZoom` callback. Wheel input accounts for line and page units.
- Use `composite: "over"` to blend a sheer surface in linear light after opaque draws.

## [0.1.0](https://github.com/tonewright/scena/releases/tag/v0.1.0) · 2026-12-29

The first release pairs the WebGL 2 viewer with the optional Rust writer for wire format 1.

### Viewer

- Draw textured meshes with `Viewer`, turn the camera with `controls` and pick parts under the pointer.
  Add lines, dots or a heat map and capture the result. Unchanged frames leave the GPU idle.
- Supply each mesh's axes, handedness and winding. Animate up to eight bone weights per vertex and combine shape keys.
  Adjacent shape edits and complete pose rows share uploads.
- Upload RGBA and supported block-compressed textures in chunks. Await `viewer.ready()` before reusing the buffers.
- Inspect one texture by channel and mip level with `FlatViewer` from `@tonewright/scena/flat`.
- Handle failures by `ScenaError.code`. JSON diagnostics omit stacks and multiline compiler output.
  Use `viewer.restored` to rebuild a scene after a lost WebGL context.

### Materials and lighting

- Start with `plain` or write a [shading](docs/SHADINGS.md) in GLSL. Combine layers on one surface.
- Use cast shadows, ambient occlusion, silhouettes, contact shadows and filtered inner outlines.
  Mark foreground and detail materials to query local shadows and partially hidden surfaces.
- Set exposure and RGB balance before bloom. Choose filmic highlight roll-off, soften the bloom threshold
  and smooth interior edges with `finish.smoothEdges`. Inspection views keep the source colours.

### Rust and JavaScript

- Write meshes, shape keys and textures with `scena-wire`. Enable `parallel` to copy large arrays on several cores.
- Read a [payload](docs/WIRE.md) as views into the original buffer with `@tonewright/scena/wire`.
  Use `load` to add it to a viewer.

### Compatibility

The browser needs ES2022, WebGL 2 and `EXT_color_buffer_float`. Building from source needs Node.js 22.18 or later.
The Rust writer needs Rust 1.88 or later and a little-endian target. The interface may change before 1.0.
