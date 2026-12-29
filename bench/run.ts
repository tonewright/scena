import { open } from "../tests/browser.ts";

const MAX_MESSAGE = 160;
const SAMPLES = 60;
const RUNS = 3;

async function measure() {
  const { page, said, close } = await open("bench", "measure", true);
  try {
    await page.setViewportSize({ width: 1785, height: 1137 });
    const runs = [];
    for (let run = 0; run < RUNS; run++) runs.push(await page.evaluate(samples => window.measure(samples), SAMPLES));
    for (const line of said) {
      console.warn(JSON.stringify({ level: "warn", source: "scena", code: "BROWSER", message: summary(line) }));
    }
    const { gpu, drawn, open: _, startup: __, ...warm } = runs[RUNS - 1];
    console.log(JSON.stringify({
      level: "info", source: "scena", code: "BENCHMARK", message: "Frame timings in milliseconds.",
      gpu, drawn, samples: SAMPLES, open: runs.map(run => run.open), startup: runs.map(run => run.startup), ...warm,
    }, (_, value) => typeof value === "number" ? Number(value.toFixed(2)) : value));
  } finally {
    await close();
  }
}

function summary(line: string): string {
  if (line.startsWith("browserType.launch:")) return "Cannot launch Chromium. Run npx playwright-core install chromium.";
  return line.trim().split(/[\r\n]/, 1)[0].slice(0, MAX_MESSAGE);
}

try {
  await measure();
} catch (error) {
  const message = error instanceof Error ? summary(error.message) : "Benchmark failed.";
  console.error(JSON.stringify({ level: "error", source: "scena", code: "BENCHMARK_FAILED", message }));
  process.exitCode = 1;
}
