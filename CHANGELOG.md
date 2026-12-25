# Changelog

**Status:** built, 2026-12-25. What changed for a program that uses Scena, newest first. Nothing is released yet.

## Unreleased

- `stood` answers where a box of a mesh's own numbers stands, and `orbit.FIELD` how much a view sees.
- A texture's bytes are the caller's again once handed over, whatever still compiles.
- A see-through part, a glow and the floor's mirror leave the canvas as bright as their light is over black.
- A frame drawn in a look that stands in for one still compiling is drawn again once that one is ready.
- `reshaped` answers where a mesh's vertices lie once its keys moved them, for a hit test on what is drawn.
- `scena-wire`'s `own` takes bytes handed over as well as lent, and a `Texture`'s list of pieces need not outlive the call.
- `layer` and `layered` lay an effect over any look; `facts` are what a look tells it.
- A look may colour the line round it by the texel, with `outline`.
- `surface` is handed the light: `void surface(inout Surface s, Light l)`.
- The first version: `Viewer`, `shading`, `plain`, `FlatViewer` and the payload, with the crate `scena-wire`.
