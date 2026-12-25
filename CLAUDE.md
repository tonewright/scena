# Working in Scena

**Status:** built, 2026-12-25. The rules of this repository, for people and agents alike.

Scena draws textured models in a web page, each part in a look its caller writes. It is a library for anyone who shows
models of a game or a tool; Timbre, a mod manager, is its first user. It knows how to draw, never what a part is.

## Start with the subject

1. Look at the working tree, and leave what somebody else changed there alone.
2. Search [DECISIONS.md](DECISIONS.md) for the subject and read the docs it names. Whether a change is Scena's at all is
   [DESIGN](docs/DESIGN.md)'s Scope, and where it goes is its Layers; what it costs is [BENCHMARKS](docs/BENCHMARKS.md).
3. Find the code that already does what you need, and its tests.

## Rules

- **No game, engine or tool in the code.** What one game's shader does is a shading its caller writes. A look that cannot
  be written shows what the contract lacks, and the contract is what changes.
- **Layers point one way**, as DESIGN draws them. Only `gpu` makes or binds what a context holds, but for what one pass alone
  owns. `src` imports no package.
- **The public interface is what `src/index.ts`, `src/flat/index.ts` and `src/wire/index.ts` export.** Each name has a word on
  it, in a caller's terms. A new one says in its commit what could not be said without it.
- **A frame is never written to**, by Scena or its caller: what changed is told by which object it is.
- **Nothing is done twice.** A frame that changed nothing sends its camera and light and no more; `tests/viewer` counts the calls. The page never
  waits for the GPU: no `readPixels` into memory, no asking a program anything before it is done.
- **A picture does not move by accident.** `npm test` compares every kept picture byte for byte. One that changes is looked
  at, blessed with `npm run bless`, and its commit says what moved and why.
- **Speed is measured, never claimed**: `npm run bench` before and after, in the commit.
- **Refused in words.** What cannot be drawn throws a `ScenaError` that names it, before the GPU does in its own.
- **One subject, one implementation.** Find the existing one first. A replacement deletes the old one in the same change.
- **Small files.** One subject each, at most 500 lines of code, tests included. None is called `util`, `common`,
  `helpers`, `shared` or `misc`.
- **Few abstractions.** Write the plain thing, and cut an interface at the second example.
- **Fix the cause where it lives.** A mitigation is called one.
- **Comments are for the public interface**: one or two lines saying what an item does and what it refuses, never restating
  its type. Private code and tests carry none, but for a hazard the code cannot state: a driver's quirk, a tolerance, the
  cause of a past defect. History and reasons go in the commit message.
- **Every test earns its place.** One test a claim, named as the claim. A test of what is drawn is a picture; of what the
  viewer does, a trial in the page; of arithmetic, plain. None asserts a time it measured.
- **Words**: plain, short, present tense, for a reader who has not seen the code. A model is never him or her.
- **Hand-formatted.** Never run `cargo fmt` or a formatter for TypeScript.
- **No model or texture of somebody else's**, here or in a picture. What you test with is made by code, or stays in
  `local/`, which Git ignores.
- **Dependencies are few.** None at run time in the page. A new one says in its commit what it saves.

`npm test` holds the layers, the sizes, the names and the README's examples. `cargo test --manifest-path
tools/checks/Cargo.toml`, by [Metronome](https://github.com/tonewright/metronome), holds the crate's, the licence header, a
machine's path, and the docs' status, length, links and index. What is over a ceiling today is listed in
`tools/checks/over.txt`, and that list only shrinks.

## Working

- One feature or one defect at a time, whole with its tests and docs. The checks it passes and its commit are
  [CONTRIBUTING](CONTRIBUTING.md)'s.
- A substantial change is reviewed for code, architecture and performance by somebody who did not write it; a small one in
  place. Its commit names only the reviews that took place.
- A choice that moves the interface is written in DESIGN in the same commit, with what it beat.
- Nothing is pushed and no repository is made public without the owner's word.

## Docs

- A **subject doc** says how one part works now, a **decision** records a choice and what it beat, a **record** is only
  added to. Each fact is stated once and linked from elsewhere; history is git's.
- A doc opens with `**Status:**`, one of built, partly built, design, superseded or record, a date and what it covers,
  under 300 characters. It has at most 24,000 characters of text outside code blocks and 200 lines, and a row in
  DECISIONS.
