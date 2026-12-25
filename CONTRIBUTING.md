# Contributing to Scena

**Status:** built, 2026-12-25. The checks a change passes and how its commit is written.

Read [the rules](CLAUDE.md) and [what is whose](docs/DESIGN.md#scope), then search [the index](DECISIONS.md) for the
subject. Keep one change on a branch.

You need Node 22.18, Rust, and the browser the pictures are drawn in:

```
npm install
npx playwright-core install chromium
```

## Working

`npm run play` opens the playground: a model, its look as you type it, and its outline, bloom, floor and unlit view. Drop a `.glb` on it, or
keep models in `local/`.

## Checks

While working, run the narrow test: `npx vitest run src/keys`. Before a commit, all of these:

```
npm run check
npm test
cargo clippy --locked --workspace --all-targets --all-features -- -D warnings
cargo test --locked --workspace --all-features
```

- **A picture that changed** is written to `tests/pictures/told/`. Look at it beside the one in `tests/pictures/kept/`.
  Where the change is meant, `npm run bless` keeps it. Pictures are drawn by Chromium's software renderer, so a GPU never
  changes one; a new version of Playwright may, and is a commit of its own.
- **A change of speed** is measured before and after with `npm run bench`.
- **A change a program would notice** has a line in the [CHANGELOG](CHANGELOG.md).
- **A change of dependencies** also runs `cargo deny --locked check licenses advisories sources bans` and `npm audit`.
- **The README's picture** is drawn by `npm run hero`.

[The workflow](.github/workflows/check.yml) runs them on Windows and Linux.

One more check needs [Metronome](https://github.com/tonewright/metronome), which is private for now: the rules our
repositories share. It is a workspace of its own, so nothing above asks for it, and whoever takes your change runs it:

```
cargo test --locked --manifest-path tools/checks/Cargo.toml
```

CI reads Metronome through the Tonewright Dependencies GitHub App, by the variable `DEPENDENCIES_APP_CLIENT_ID` and the
secret `DEPENDENCIES_APP_PRIVATE_KEY`.

## Commits

One commit holds one whole change with its tests and docs. Its subject is a Conventional Commit of at most 72
characters: `type(scope): what is now true`. The type is `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`,
`ci`, `chore` or `revert`; the scope is a folder of `src`, `wire`, `playground`, `bench` or a doc's name, lowercased, and may
be left out. Never `!`.

The body says the cause, the numbers, which pictures moved and why, and what was left out. Then the trailers:

| Trailer | On |
| :--- | :--- |
| `Release-note` | a `feat`, `fix` or `perf` a host would notice: one sentence of at most 140 characters, or `none` before the first release |
| `Issue`, `Regressed-by` | a change that answers one |
| `Reviewed` | every commit, last: the reviews that took place, and only those |

No attribution lines.

## Licence

A contribution is under [GPL-3.0-or-later](LICENSE). Code derived from elsewhere keeps its notices, and
[NOTICES](NOTICES.md) names the project, its licence and what was taken.
