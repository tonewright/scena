# Contributing to Scena

Bug reports, questions and fixes are welcome. Before a larger change, read [what belongs here](docs/DESIGN.md#scope) and
open an issue. You need Node 22.18 or later, Rust installed with rustup, and the browser the pictures are drawn in:

```sh
npm install
npx playwright-core install chromium
```

`npm run play` starts the playground and prints its address. It opens `.glb` files, and `scena-wire` payloads saved as
`.scna`: drop one on the page, or keep it in `local/`.

## Checks

While you work, run only the tests you need, such as `npx vitest run src/keys`. Before you open a pull request, run these:

```sh
npm run check
npm test
cargo clippy --locked --workspace --all-targets --all-features -- -D warnings
cargo test --locked --workspace --all-features
cargo test --locked --manifest-path tools/checks/Cargo.toml
```

The tests include [the rules](CLAUDE.md) that a machine can check. Do not run `cargo fmt` or a formatter for TypeScript: the
code is formatted by hand.

| If you change | Also |
| :--- | :--- |
| A picture | compare the new one in `tests/pictures/told` with the old one in `tests/pictures/kept`. If you meant it, run `npm run bless` |
| Speed | run `npm run bench` [before and after](docs/BENCHMARKS.md#comparing) |
| The payload's bytes | update [WIRE](docs/WIRE.md), and run `cargo test` with the environment variable `BLESS` set to `1` to write the test's payload again |
| The README's picture | confirm permission to share the screenshot and describe its source in [NOTICES](NOTICES.md) |
| Something a program would notice | add a line to the [changelog](CHANGELOG.md) |
| A dependency | `cargo install cargo-deny`, then `cargo deny --locked check licenses advisories sources bans`, and `npm audit` |

The pictures are drawn by Chromium's software renderer, so your GPU does not change them. A new Playwright may: commit that
upgrade on its own.

[CI](.github/workflows/check.yml) runs the checks on Windows and Linux, and builds the crate with Rust 1.88. [A weekly
run](.github/workflows/weekly.yml) looks for new advisories.

Use models and textures you made yourself. Do not commit a game's files or a path from your machine. You can list words that
must not reach the repository in `local/unsaid.txt`, one a line: Git ignores that file, and the tests read it.

## Commits

One commit holds one whole change, with its tests and docs. The subject is a [Conventional
Commit](https://www.conventionalcommits.org) of at most 72 characters: `type(scope): what is now true`. The type is `feat`,
`fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore` or `revert`. The scope is a folder of `src`, `scena-wire`,
`playground`, `bench` or a doc, in lower case; it can be left out. Do not use `!`.

The body gives the cause, the times before and after if speed is the point, which pictures changed and why, and what was
left out. The trailers follow:

| Trailer | When |
| :--- | :--- |
| `Release-note` | on a `feat`, `fix` or `perf` that a program would notice: one sentence of at most 140 characters, or `none` before the first release |
| `Issue`, `Regressed-by` | when the commit answers one |
| `Reviewed` | on every commit on `main`, last: the reviews that took place. The maintainer who merges it adds this |

Do not add lines that credit a tool.

A contribution is under [GPL-3.0-or-later](LICENSE). If you bring in code from elsewhere, keep its notices and name it in
[NOTICES](NOTICES.md).
