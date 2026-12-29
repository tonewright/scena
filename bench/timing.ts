import type { Frame, Viewer } from "../src/index.ts";

/** Median and 95th percentile in milliseconds. */
export type Timed = { page: number; gpu: number; pageP95: number; gpuP95: number };

type Timer = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };

export const median = (of: number[]) => [...of].sort((a, b) => a - b)[Math.floor(of.length / 2)] ?? NaN;
const p95 = (of: number[]) => [...of].sort((a, b) => a - b)[Math.ceil(0.95 * of.length) - 1] ?? NaN;
const pause = (ms: number) => new Promise((then) => setTimeout(then, ms));

const FRAMES_PER_TURN = 4;
const POLL_MS = 4;
const QUERY_TIMEOUT_MS = 15_000;

export function timings(gl: WebGL2RenderingContext, viewer: Viewer, frames: number) {
  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2") as Timer | null;
  return async (step: (n: number) => Frame): Promise<Timed> => {
    const page: number[] = [];
    const queries: WebGLQuery[] = [];
    try {
      for (let n = 0; n < frames; n++) {
        if (timer) {
          const query = gl.createQuery();
          if (!query) throw Error("Cannot allocate GPU timer.");
          queries.push(query);
          gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
        }
        try {
          const at = performance.now();
          if (!viewer.draw(step(n))) throw Error("Incomplete benchmark frame.");
          page.push(performance.now() - at);
        } finally {
          if (timer) gl.endQuery(timer.TIME_ELAPSED_EXT);
        }
        if ((n + 1) % FRAMES_PER_TURN === 0) await pause(POLL_MS);
      }
      const submitted = { page: median(page), pageP95: p95(page) };
      if (!timer) return { ...submitted, gpu: NaN, gpuP95: NaN };
      const deadline = performance.now() + QUERY_TIMEOUT_MS;
      while (!queries.every(query => gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE))) {
        if (gl.isContextLost() || performance.now() > deadline) throw Error("GPU timer interrupted.");
        await pause(POLL_MS);
      }
      const gpu = queries.map(query => (gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6);
      const interrupted = gl.getParameter(timer.GPU_DISJOINT_EXT);
      return { ...submitted, gpu: interrupted ? NaN : median(gpu), gpuP95: interrupted ? NaN : p95(gpu) };
    } finally {
      for (const query of queries) gl.deleteQuery(query);
    }
  };
}
