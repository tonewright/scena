# Notices

Scena itself is [GPL-3.0-or-later](LICENSE), Copyright 2026 stringwright.

The README shows a rendering of Cadenza Body with permission. The mesh and textures are separate from Scena
and are not included in the repository or package.

The browser library has no dependencies, so a program that ships it has only Scena's licence to meet.

The Rust crate's direct dependencies are below. `cargo tree -p scena-wire --all-features` lists all of them.

| Crate, for `scena-wire` | For | Licence |
| :--- | :--- | :--- |
| `bytemuck` | viewing numbers as bytes | Zlib, MIT or Apache-2.0 |
| `thiserror` | error types | MIT or Apache-2.0 |
| `rayon`, with the `parallel` feature | copying on several cores | MIT or Apache-2.0 |

`cargo deny --locked check licenses` rejects any licence not on the list in `deny.toml`. Development uses Vite, Vitest,
TypeScript, pngjs and Metronome, and Playwright's Chromium to draw the pictures. None of them ships.
