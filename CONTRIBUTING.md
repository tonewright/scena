# Contributing to Scena

For larger changes, check the [scope](docs/DESIGN.md#scope) and open an issue first.
Follow the [code of conduct](https://github.com/tonewright/.github/blob/main/CODE_OF_CONDUCT.md). Report sensitive problems [privately](SECURITY.md).

For a rendering problem, include the revision, browser and GPU. Provide a small code sample with
generated geometry and describe the expected image. Explain any reference image changes in the pull
request.

## Setup

Install Node.js 22.18 or later and Rust through rustup. Run from the repository root.

```sh
npm ci
npx playwright-core install --with-deps chromium
```

Run `npm run play` to open the [playground](README.md#try-the-playground).

## Checks

Run focused tests while editing, for example `npx vitest run src/keys`. Before submitting, run

```sh
npm run check
npm test
cargo clippy --locked --workspace --all-targets --all-features -- -D warnings
cargo test --locked --workspace --all-features
cargo test --locked --manifest-path tools/checks/Cargo.toml
```

The tests compile the TypeScript examples, compare rendered images and check repository
rules, including documentation links. Format Rust and TypeScript by hand.

| Change | Additional checks |
| --- | --- |
| Rendering | Compare `tests/pictures/told` with `tests/pictures/kept`. Run `npm run bless` only for intentional differences. |
| Performance | [Benchmark](docs/BENCHMARKS.md#comparing) before and after the change. |
| Payload layout | Update the [wire format](docs/WIRE.md) and run `cargo test` with `BLESS=1` to regenerate the fixture. |
| Public behaviour | Update the relevant [guide](DECISIONS.md) and [changelog](CHANGELOG.md). |
| Dependencies | Install `cargo-deny`, then run `cargo deny --locked check licenses advisories sources bans` and `npm audit`. |

Chromium’s software renderer draws the test images. Upgrade Playwright separately because
it can change pixels. [CI](.github/workflows/check.yml) tests Windows, Linux and Rust 1.88.
[A weekly check](.github/workflows/weekly.yml) reviews dependency advisories.

## Submitting changes

Keep each change with its tests and documentation. Use a present-tense
[Conventional Commit](https://www.conventionalcommits.org) subject of at most 72 characters.
Explain the reason, visible differences, verification and any performance impact.
For user-visible features, fixes or performance changes, include a `Release-note`
trailer of at most 140 characters.

Generate test data in code. Keep third-party models, textures and machine paths out
of Git. Confirm permission for screenshots and credit their sources in [Notices](NOTICES.md).
Contributions use [GPL-3.0-or-later](LICENSE). Preserve third-party licence notices.
