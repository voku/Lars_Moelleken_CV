import { fileURLToPath } from "node:url";
import { chromium, type Browser, type LaunchOptions, type Page } from "playwright";
import { createServer } from "vite";

/**
 * Runs this project's own browser modules outside the website, in a headless Chromium. The recorder, the
 * command-line check and the browser tests all use it, so they judge pages with the code visitors get.
 */
export interface BrowserHost {
  readonly page: Page;
  /** Calls an exported function of a module, given by its path in this project. Arguments and result travel as JSON. */
  call<T>(module: string, name: string, ...args: readonly unknown[]): Promise<T>;
  close(): Promise<void>;
}

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BASE = "/Lars_Moelleken_CV/";

async function launch(options: LaunchOptions): Promise<Browser> {
  try {
    return await chromium.launch(options);
  } catch (error) {
    // CI images ship Google Chrome but not Playwright's own build.
    return chromium.launch({ ...options, channel: "chrome" }).catch(() => { throw error; });
  }
}

/** Scroll bars take away room as in an ordinary window on Windows. Without a visible window, browsers leave them out. */
export async function openBrowserHost({ showsScrollBars = false } = {}): Promise<BrowserHost> {
  const server = await createServer({
    root: ROOT,
    server: { port: 0, host: "127.0.0.1", hmr: false, watch: null },
    logLevel: "error",
  });
  let browser: Browser | undefined;
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === "string") throw new Error("The local page server did not start.");
    browser = await launch(showsScrollBars ? { ignoreDefaultArgs: ["--hide-scrollbars"] } : {});
    const page = await (await browser.newContext()).newPage();
    // Any small text file of this site gives the modules an empty page to work on.
    await page.goto(`http://127.0.0.1:${address.port}${BASE}robots.txt`);
    const running = browser;
    return {
      page,
      call: <T>(module: string, name: string, ...args: readonly unknown[]) => page.evaluate(
        async ([file, key, input]) => {
          // Written as text, because the test runner would replace an ordinary import() here by its own.
          const load = new Function("file", "return import(file)") as (file: string) => Promise<Record<string, (...args: unknown[]) => Promise<T>>>;
          return (await load(file))[key]!(...input);
        },
        [`${BASE}${module}`, name, args] as const,
      ),
      async close() {
        await running.close();
        await server.close();
      },
    };
  } catch (error) {
    await browser?.close();
    await server.close();
    throw error;
  }
}
