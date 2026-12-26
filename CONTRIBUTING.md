# Contributing to Scena

**Status:** built, 2026-12-26. The checks a change must pass and how to write its commit.

Read [the rules](CLAUDE.md) and [what belongs in Scena](docs/DESIGN.md#scope), then look up your subject in
[the index](DECISIONS.md). Put one change on a branch.

You need Node 22.18 or later, Rust through rustup, and the browser the pictures are drawn in:

```
npm install
npx playwright-core install chromium
```

## Working

`npm run play` opens the playground: a model, an editor for its shading, and switches for outline, bloom, floor and the unlit
view. Drop a `.glb` or `.scna` file on it, or put files in `local/`.

## Checks

While working, run only the tests you need, for example `npx vitest run src/keys`. Before a commit, run all of these:

```
npm run check
npm test
cargo clippy --locked --workspace --all-targets --all-features -- -D warnings
cargo test --locked --workspace --all-features
```

- **If a picture changes**, the new one is written to `tests/pictures/told/`. Compare it with the one in
  `tests/pictures/kept/`. If the change is intended, run `npm run bless` to accept it. Pictures are drawn by Chromium's
  software renderer, so your GPU does not affect them. A new Playwright version may; commit that upgrade separately.
- **If speed could change**, run `npm run bench` before and after.
- **If a program using Scena would notice**, add a line to the [CHANGELOG](CHANGELOG.md).
- **If a dependency changes**, also run `cargo deny --locked check licenses advisories sources bans` and `npm audit`.
- **If the README's picture should change**, run `npm run hero` to draw it again.

[The workflow](.github/workflows/check.yml) runs these checks on Windows and Linux.

Contributors can stop here. One more check covers the docs' length and links and the licence headers. It needs Metronome, a
crate that is private for now, so a maintainer runs it:

```
cargo test --locked --manifest-path tools/checks/Cargo.toml
```

CI skips this check for pull requests from forks. In this repository a GitHub App gives CI read access to Metronome, through
the variable `DEPENDENCIES_APP_CLIENT_ID` and the secret `DEPENDENCIES_APP_PRIVATE_KEY`.

## Commits

A commit holds one complete change with its tests and docs. Its subject is a Conventional Commit of at most 72 characters:
`type(scope): what is now true`. The type is `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore` or
`revert`. The scope is optional: a folder of `src`, `scena-wire`, `playground`, `bench` or a doc's name, in lowercase. Do not
use `!`.

The body gives the cause, any measurements, which pictures changed and why, and what was left out. End with these trailers:

| Trailer | On |
| :--- | :--- |
| `Release-note` | a `feat`, `fix` or `perf` that a program using Scena would notice: one sentence of at most 140 characters, or `none` before the first release |
| `Issue`, `Regressed-by` | a change that closes an issue or fixes a regression |
| `Reviewed` | every commit, last: the reviews that were done |

Do not add attribution lines such as `Co-authored-by`.

## Licence

Contributions are licensed under [GPL-3.0-or-later](LICENSE). Code derived from another project keeps its notices, and
[NOTICES](NOTICES.md) names the project, its licence and what was taken.
