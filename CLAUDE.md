# Working in Scena

The rules of this repository, for people and agents alike. [CONTRIBUTING](CONTRIBUTING.md) has the commands to run and the
commit format.

Scena draws textured models in a web page, with a shading its caller writes for each part. It is a library for any program
that shows models from a game or a tool. It draws parts; it does not know what a part is.

## Before you start

1. Check the working tree and leave other people's changes alone.
2. Look up the subject in [DECISIONS.md](DECISIONS.md) and read the docs it names. [DESIGN](docs/DESIGN.md)'s Scope says
   whether a change belongs in Scena, and its Source folders say where. [BENCHMARKS](docs/BENCHMARKS.md) gives the cost.
3. Find the existing code and tests for it.

## Rules

- **No game, engine or tool in the code.** Behaviour specific to one game belongs in a shading its caller writes. If a
  shading cannot express it, change the shading interface.
- **Imports follow the folder order** in DESIGN. Only `gpu` creates or binds WebGL objects, except those a single pass owns.
  `src` imports no package.
- **The public interface is what `src/index.ts`, `src/flat/index.ts` and `src/wire/index.ts` export.** Each exported name has
  a doc comment in a caller's terms. The commit that adds one says why it was needed.
- **A frame is never modified**, by Scena or its caller. Changes are detected by reference.
- **Do not repeat work.** Redrawing an unchanged frame uploads only its camera and light; `tests/viewer` counts the calls.
- **Do not block on the GPU**: no `readPixels` into memory, and no query of a program before it has compiled. Where the
  browser cannot report that, programs are finished one at a time.
- **Pictures change only on purpose.** `npm test` compares every kept picture pixel for pixel. Look at one that changes,
  accept it with `npm run bless`, and say in the commit what changed and why.
- **Measure speed.** Put the results of `npm run bench` from before and after in the commit.
- Name non-obvious constants or explain their units and purpose inline. Leave obvious arithmetic alone.
- Use stable error codes and short messages. Throw `ScenaError` before WebGL fails. Log once at the handling boundary
  as JSON with `level`, `source`, `code` and `message`. Omit payloads and stacks.
- **One implementation of each thing.** Look for an existing one first. A replacement deletes the old one in the same change.
- **Small files.** One subject each, at most 500 lines of code, tests included. None is called `util`, `common`,
  `helpers`, `shared` or `misc`.
- **Few abstractions.** Write direct code. Add an interface when a second case needs it.
- **Fix the cause, not the symptom.** If a change only works around a problem, say so.
- **Comments document the public interface**: one or two lines on what an item does and when it fails, without repeating its
  type. Private code and tests have none, except for something the code cannot show: a driver bug, a tolerance, the cause of
  an earlier defect. History and reasons go in the commit message.
- **One test per behaviour**, named after it. Test drawing with a picture, the viewer in `tests/viewer`, and arithmetic with
  a unit test. No test asserts a measured time.
- **Plain words.** Write short sentences in the present tense, for a reader who has not seen the code. No metaphors, slogans
  or padding. Do not call a model him or her.
- **Hand-formatted.** Never run `cargo fmt` or a formatter for TypeScript.
- Keep third-party models and textures out of Git. Generate test data in code. Keep local assets in the ignored
  `local/` directory. Approved screenshots of Cadenza Body may illustrate the README.
- **Few dependencies.** The browser library has none at run time. The commit that adds one says why.

`npm test` checks the imports, file sizes and names of the TypeScript, and that the TypeScript examples in the README and
SHADINGS compile. `cargo test --manifest-path tools/checks/Cargo.toml` checks the same limits for the Rust crate, plus
licence headers, machine paths in files, and the docs' status, length, links and index. Files over a limit are listed in
`tools/checks/over.txt`; do not add to it.

## Working

- Finish one feature or fix at a time, with its tests and docs.
- Someone other than the author reviews a substantial change for code, architecture and performance. The author may review a
  small one. The commit names only reviews that were done.
- Record a change to the interface in DESIGN in the same commit, with the alternatives rejected.
- Do not push without the owner's approval.
- Commits and pull requests do not credit AI tools.

## Docs

- A **subject doc** describes how a part works now. A **decision** records a choice and its alternatives. A **record** is
  only appended to. State each fact once and link to it. Leave history to Git.
- A doc in `docs/` opens with `**Status:**`, one of built, partly built, design, superseded or record, a date and what it
  covers, under 300 characters. It has at most 200 lines, and a row in DECISIONS.
