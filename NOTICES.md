# Notices

**Status:** built, 2026-12-25. The work of others Scena is built with, and what a program that ships it carries.

Scena itself is [GPL-3.0-or-later](LICENSE), Copyright 2026 stringwright.

The page's part has no dependency, so a program that ships it carries Scena's notice alone.

| Crate, for `scena-wire` | For | Licence |
| :--- | :--- | :--- |
| `bytemuck` | numbers seen as bytes | Zlib, MIT or Apache-2.0 |
| `thiserror` | errors | MIT or Apache-2.0 |
| `rayon`, with the `parallel` feature | copying on every core | MIT or Apache-2.0 |

`cargo deny --locked check licenses` refuses a licence the GPL does not take. Development uses Vite, Vitest,
TypeScript and pngjs, and Playwright's Chromium to draw the pictures; none of them ships.
