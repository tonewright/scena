# Working on Scena

Read [Contributing](CONTRIBUTING.md) and the relevant [guide](DECISIONS.md).
Check the working tree and preserve unrelated changes.

- Keep game and tool conventions in caller-defined shadings. Follow the [source boundaries](docs/DESIGN.md#source-folders).
  Only `gpu` and individual passes manage WebGL objects. The browser library has no runtime dependencies.
- Document exports from `src/index.ts`, `src/flat/index.ts` and `src/wire/index.ts` in caller terms.
  Explain units, defaults, errors and non-obvious constants.
- Treat frames as immutable. Avoid repeated uploads, synchronous pixel reads and queries on unfinished programs.
  Use stable `ScenaError` codes and report failures once.
- Give each module one subject. Keep files under 500 lines of code, including tests.
  Reuse existing implementations and format by hand.
- Test arithmetic directly, viewer behaviour in `tests/viewer` and rendering with generated pictures.
  Measure performance separately. Review every changed picture before accepting it.
- Explain interface choices and trade-offs in the design guide. Index each document under `docs/`
  in [DECISIONS.md](DECISIONS.md). Include a dated status and stay within 200 lines.
  Append new measurements to benchmark records. Keep historical details in Git.
- Keep private assets outside Git. Obtain independent review for substantial work and approval before pushing.
  Record only completed reviews. Omit attribution trailers.
