import * as loading from "./loading.ts";
import * as mended from "./mended.ts";
import * as plain from "./trials.ts";

const trials = { ...plain, ...mended, ...loading };

export type Trials = typeof trials;

declare global {
  interface Window {
    trials: Trials;
  }
}

window.trials = trials;
