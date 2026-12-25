import { fileURLToPath } from "node:url";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** A page of this repository open in a browser of its own, and everything it complained of. */
export type Opened = { readonly page: Page; readonly said: string[]; close(): Promise<void> };

/**
 * Open the page in `folder` and wait until its window has `ready`. It is drawn in software unless `gpu`: a GPU's own
 * rounding is its own, and another machine's differs.
 */
export async function open(folder: string, ready: string, gpu = false): Promise<Opened> {
  const server = await createServer({ root: ROOT + folder, configFile: false, logLevel: "error", optimizeDeps: { noDiscovery: true }, server: { port: 0, hmr: false, fs: { allow: [ROOT] } } });
  await server.listen();
  // The headless shell has no GPU; the whole browser, headless, has.
  const browser = await chromium.launch(gpu ? { channel: "chromium", args: ["--enable-gpu", "--ignore-gpu-blocklist"] } : { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const said: string[] = [];
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) said.push(message.text());
  });
  page.on("pageerror", (error) => said.push(String(error)));
  await page.goto(server.resolvedUrls!.local[0]);
  await page.waitForFunction((name) => name in window, ready);
  return {
    page, said,
    close: async () => {
      await browser.close();
      await server.close();
    },
  };
}
