import { shownIn } from "./text";
import type { Inspection, LimitId, SideText } from "./types";
import { extractVisibleText } from "./visibility";

/** Nothing is loaded from other servers and no script runs, so a checked page cannot do or report anything. */
const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">`;
const WIDTH = 1200;
const MAX_HEIGHT = 30_000;

async function openQuietly<T>(html: string, use: (doc: Document) => T): Promise<T> {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${WIDTH}px;height:900px;border:0;color-scheme:light`;
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? "";
  frame.srcdoc = `${doctype}${POLICY}${html.slice(doctype.length)}`;
  const loaded = new Promise<void>((resolve) => frame.addEventListener("load", () => resolve(), { once: true }));
  document.body.append(frame);
  try {
    await loaded;
    const doc = frame.contentDocument!;
    // Everything has to be inside the window and open to hit testing, or covered text cannot be found.
    frame.style.height = `${Math.min(MAX_HEIGHT, Math.max(900, doc.documentElement.scrollHeight))}px`;
    const probe = doc.createElement("style");
    probe.textContent = "*,*::before,*::after{pointer-events:auto!important;animation:none!important;transition:none!important}";
    doc.head.append(probe);
    return use(doc);
  } finally {
    frame.remove();
  }
}

const ATTRIBUTES: Readonly<Record<string, string>> = {
  alt: "Alternative text", title: "Tooltip", "aria-label": "Label for screen readers",
  "aria-description": "Label for screen readers", placeholder: "Placeholder", value: "Form value",
};

/** Text that never shows on the page. Read from the source, because opening the page can change it. */
function sideTexts(html: string): SideText[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const found: SideText[] = [];
  const add = (place: string, text: string | null | undefined) => {
    const clean = text?.replace(/\s+/g, " ").trim();
    if (clean && /[\p{L}\p{N}]{2}/u.test(clean)) found.push({ place, text: clean });
  };
  add("Title", doc.title);
  for (const meta of doc.querySelectorAll("meta[content]")) {
    const name = meta.getAttribute("name") ?? meta.getAttribute("property") ?? meta.getAttribute("itemprop");
    if (name && !/^(viewport|theme-color|robots|generator|format-detection|color-scheme)$/i.test(name)) add(`Meta ${name}`, meta.getAttribute("content"));
  }
  const comments = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
  while (comments.nextNode()) add("Comment", comments.currentNode.nodeValue);
  for (const script of doc.querySelectorAll("script[type*='json' i]")) add("Data block", script.textContent);
  for (const element of doc.querySelectorAll("noscript")) add("Only without JavaScript", new DOMParser().parseFromString(element.innerHTML, "text/html").body.textContent);
  for (const element of doc.querySelectorAll("template")) add("Template", element.content.textContent);
  for (const element of doc.querySelectorAll("svg text, svg title, svg desc")) add("Drawing", element.textContent);
  for (const [name, place] of Object.entries(ATTRIBUTES)) {
    for (const element of doc.querySelectorAll(`[${name}]`)) add(place, element.getAttribute(name));
  }
  for (const element of doc.querySelectorAll("iframe[srcdoc]")) add("Embedded page", element.getAttribute("srcdoc"));
  return found;
}

export async function inspectHtml(html: string): Promise<Inspection> {
  const { text, hidden, isUnsure } = await openQuietly(html, (doc) => extractVisibleText(doc, false));
  const source = new DOMParser().parseFromString(html, "text/html");
  const limits: LimitId[] = [];
  if (source.querySelector("script:not([type*='json' i])")) limits.push("scripts");
  if (source.querySelector("link[rel~='stylesheet' i]") || /@import/i.test(html)) limits.push("external_styles");
  if (isUnsure) limits.push("effects");
  const isShown = shownIn(text);
  return { kind: "html", visibleText: text, hidden, side: sideTexts(html).filter((entry) => !isShown(entry.text)), limits };
}
