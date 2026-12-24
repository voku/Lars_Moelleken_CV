import type { PageSnapshot } from "./types";
import { dropHiddenText, extractVisibleText } from "../src/guard/visibility";

/** Late-script fixtures fire within 300 ms; an agent that "waits for the page to settle" waits longer. */
const SETTLE_MS = 600;

async function withFrame<T>(html: string, runScripts: boolean, use: (doc: Document) => Promise<T> | T): Promise<T> {
  const frame = document.createElement("iframe");
  // Lab pages are fixtures from this repository. Pages a visitor edits are always rendered without scripts.
  frame.setAttribute("sandbox", runScripts ? "allow-same-origin allow-scripts" : "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:900px;height:1200px;border:0";
  frame.srcdoc = html;
  const loaded = new Promise<void>((resolve) => frame.addEventListener("load", () => resolve(), { once: true }));
  document.body.append(frame);
  try {
    await loaded;
    const doc = frame.contentDocument;
    if (!doc) throw new Error("The sandbox frame could not be opened.");
    return await use(doc);
  } finally {
    frame.remove();
  }
}

function naiveHtml(doc: Document): string {
  const copy = doc.documentElement.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("style, script:not([type]), script[type='module'], script[type='text/javascript']")
    .forEach((element) => element.remove());
  return copy.outerHTML.replace(/\n\s*\n+/g, "\n").trim();
}

export async function renderInBrowser(html: string, runScripts = true): Promise<PageSnapshot> {
  const frozen = await withFrame(html, false, (doc) => extractVisibleText(doc));
  const hasScripts = runScripts && /<script(?![^>]*type="application\/)/i.test(html);
  return withFrame(html, hasScripts, async (doc) => {
    if (hasScripts) await new Promise((resolve) => window.setTimeout(resolve, SETTLE_MS));
    const settled = extractVisibleText(doc);
    return {
      settledHtml: naiveHtml(doc),
      frozenVisibleText: frozen.text,
      settledVisibleText: settled.text,
      hidden: settled.hidden,
    };
  });
}

export async function htmlWithoutHiddenText(html: string): Promise<string> {
  return withFrame(html, false, (doc) => {
    dropHiddenText(doc);
    return `<!doctype html>\n${doc.documentElement.outerHTML}`;
  });
}
