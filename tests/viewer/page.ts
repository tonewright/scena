import * as worker from "./worker.ts";
import * as coverage from "./coverage.ts";
import * as failures from "./failures.ts";
import * as loading from "./loading.ts";
import * as memory from "./memory.ts";
import * as mended from "./mended.ts";
import * as plain from "./trials.ts";

const trials = { ...worker, ...coverage, ...failures, ...plain, ...mended, ...loading, ...memory };

export type Trials = typeof trials;

declare global {
  interface Window {
    trials: Trials;
  }
}

window.trials = trials;
