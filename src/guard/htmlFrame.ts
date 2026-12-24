import type { Box } from "./ink";

/** Opens web pages in a frame of their own, where they can neither load nor run anything. */

/** Size of the window the page is opened in, like on an ordinary laptop. */
export const WINDOW = { width: 1440, height: 900 } as const;
/** Up to here, a page that is a bit too wide still shows on a common large screen. */
export const MAX_RIGHT = 1920;

/** Nothing is loaded from other servers and no script runs, so a checked page cannot do or report anything. */
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
/** Fonts and pictures in the file are ready at once. This is for broken ones, in milliseconds. */
const MAX_WAIT = 3000;

/** `isOld` is for files without a doctype. Browsers follow older rules for them. */
export async function withFrame<T>(isOld: boolean, { width, height }: { readonly width: number; readonly height: number }, use: (doc: Document) => Promise<T>): Promise<T> {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${width}px;height:${height}px;border:0;color-scheme:light`;
  const loaded = new Promise<void>((resolve) => frame.addEventListener("load", () => resolve(), { once: true }));
  // A frame without a page follows the older rules.
  if (!isOld) frame.srcdoc = "<!doctype html>";
  document.body.append(frame);
  try {
    await loaded;
    const doc = frame.contentDocument!;
    const policy = doc.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = POLICY;
    doc.head.append(policy);
    return await use(doc);
  } finally {
    frame.remove();
  }
}

/** Waits for the fonts and pictures that are part of the file. */
export async function partsOf(doc: Document): Promise<void> {
  const ready = Promise.all([doc.fonts.ready, ...[...doc.images].map((image) => image.decode().catch(() => undefined))]);
  await Promise.race([ready, new Promise((resolve) => setTimeout(resolve, MAX_WAIT))]);
}

/** Height of all that one can scroll through. */
export const heightOf = (doc: Document): number => (doc.scrollingElement ?? doc.documentElement).scrollHeight;

/** All rules of the page, with those inside other rules. */
export function rulesOf(doc: Document): CSSRule[] {
  const inner = (rules: CSSRuleList): CSSRule[] => [...rules].flatMap((rule) => [rule, ...("cssRules" in rule ? inner(rule.cssRules as CSSRuleList) : [])]);
  return [...doc.styleSheets].flatMap((sheet) => inner(sheet.cssRules));
}

/** Cuts a text into words. Long runs without a space, as in Japanese, are cut as well. */
export const cutWords = (text: string): RegExpStringIterator<RegExpExecArray> => text.matchAll(/\S{1,24}/gu);

/** Finds the boxes of a piece of text on its page. */
export function boxesIn(range: Range, node: Text, start = 0, length = node.length): Box[] {
  range.setStart(node, start);
  range.setEnd(node, start + length);
  return [...range.getClientRects()].filter(({ width, height }) => width > 0 && height > 0).map(({ left, top, right, bottom }) => ({ left, top, right, bottom }));
}
