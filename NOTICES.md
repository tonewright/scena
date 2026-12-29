# Notices

Scena itself is [GPL-3.0-or-later](LICENSE), Copyright 2026 stringwright.

The README shows a rendering of Cadenza Body with permission. The mesh and textures are separate from Scena
and are not included in the repository or package.

The browser library has no runtime dependencies.

Run `cargo tree -p scena-wire --all-features` for the full Rust dependency tree.

| Direct dependency of `scena-wire` | Purpose | Licence |
| :--- | :--- | :--- |
| `bytemuck` | viewing numbers as bytes | Zlib, MIT or Apache-2.0 |
| `thiserror` | error types | MIT or Apache-2.0 |
| `rayon`, with the `parallel` feature | copying on several cores | MIT or Apache-2.0 |

Vite, Vitest, TypeScript, pngjs, Metronome and Playwright’s Chromium are development tools.
The distributed library excludes them.
