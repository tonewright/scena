import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright-core";
import { createServer } from "vite";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** A page of this repository open in its own browser, and every error it logged. */
export type Opened = { readonly page: Page; readonly said: string[]; close(): Promise<void> };

/**
 * Open the page in `folder` and wait until its window has `ready`. Drawn in software unless `gpu`, because rounding
 * differs between GPUs.
 */
export async function open(folder: string, ready: string, gpu = false): Promise<Opened> {
  const server = await createServer({ root: ROOT + folder, configFile: false, logLevel: "error", optimizeDeps: { noDiscovery: true }, server: { port: 0, hmr: false, fs: { allow: [ROOT] } } });
  let browser: Browser | undefined;
  async function close() {
    try {
      await browser?.close();
    } finally {
      await server.close();
    }
  }
  try {
    await server.listen();
    const args = ["--enable-gpu", "--ignore-gpu-blocklist", "--disable-software-rasterizer"];
    if (process.platform === "linux") args.push("--ozone-platform=x11", "--use-gl=angle", "--use-angle=gl");
    browser = await chromium.launch(gpu ? { channel: "chromium", args } : { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    const said: string[] = [];
    page.on("console", (message) => {
      if (["error", "warning"].includes(message.type())) said.push(message.text());
    });
    page.on("pageerror", (error) => said.push(String(error)));
    await page.goto(server.resolvedUrls!.local[0]);
    await page.waitForFunction((name) => name in window, ready);
    return { page, said, close };
  } catch (error) {
    await close();
    throw error;
  }
}
