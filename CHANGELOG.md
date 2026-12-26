# Changelog

**Status:** built, 2026-12-26. What changed for a program that uses Scena, newest first. Nothing is released yet.

## Unreleased

- `stood` returns a mesh's box converted to Scena's space. `orbit.FIELD` is the camera's vertical field of view.
- The bytes passed to `viewer.texture` can be reused at once, even while shaders compile.
- Transparent parts, bloom and the floor's reflection reach the page at the brightness their linear light has over black.
- A frame drawn with a substitute shading is drawn again once the real one has compiled.
- `reshaped` returns a mesh's vertex positions with its shape keys applied, for hit tests.
- `Payload::own` takes owned as well as borrowed bytes, and the list of pieces in a `Texture` need not outlive the call.
- `layer` and `layered` add an effect over any shading. `facts` pass values from a shading to its layers.
- A shading can set its outline's colour per pixel, with `outline`.
- `surface` receives the light: `void surface(inout Surface s, Light l)`.
- First version: `Viewer`, `shading`, `plain`, `FlatViewer`, the payload format and the crate `scena-wire`.
