# Changelog

What changed for a program that uses Scena, newest first. Nothing is released yet.

## Unreleased

- Batch adjacent shape edits and full rows of a pose. Retry a pose after an allocation failure.
- Reuse the texture upload buffer and keep the upload budget across consecutive `ready()` calls.

- Accumulate ambient occlusion on a fixed grid for stable shadow transitions.
- Separate multisample coverage from colour writes to reduce variation on repeated hardware draws.

- Handle failures by `ScenaError.code`. JSON diagnostics omit stacks and multiline compiler output.
- Reject invalid pixel budgets, scale, bloom and floor settings. Clean up partial shader allocations.

- Reduce repeating colour patterns where translucent surfaces overlap at fractional scales with `finish.smoothEdges`.

- Reduce visible dithering on translucent surfaces at fractional pixel scales with `finish.smoothEdges`.
- Balance partial detail visibility across both edges of a moving foreground.
- Set `finish.smoothEdges` to soften jagged interior edges without changing silhouette coverage.
- Reduce flicker in soft inner lines when a crease moves a fraction of a pixel.
- Mark foreground and detail materials to query local shadows and partially hidden surfaces.
- Set `outline.perspective` to ease out strokes where their projected direction vanishes.

- Select `tone: "filmic"` for gradual highlight roll-off and set `bloom.knee` to soften the threshold.
- Set exposure in stops and linear RGB balance on a frame. Both affect bloom and leave inspection views unchanged.
- Add silhouette and contact shadow queries for shadings and an optional soft inner outline.
- Contact shadows respect each draw's shadow setting. Moving the key light reuses visible depth and ambient occlusion.
- First version.
