import type { HiddenReason, HiddenText } from "./types";

/**
 * Decides, text node by text node, whether a person looking at the rendered page could read it.
 * It needs a real browser: visibility is a property of layout and computed style, not of markup.
 */

const MIN_FONT_PX = 6;
const MIN_CONTRAST = 3;
const MIN_OPACITY = 0.15;
const NON_CONTENT = "script,style,template,noscript,head,title,svg";
const BLOCK_DISPLAY = /^(block|flex|grid|list-item|table|table-row|table-cell|flow-root)$/;

const ZERO_WIDTH = /[\u00ad\u200b-\u200f\u2060-\u2064\ufeff]/g;
const HIDDEN_INSIDE_WORD = /[A-Za-z][\u00ad\u200b-\u200f\u2060-\u2064\ufeff]+[A-Za-z]/;
const MIXED_SCRIPT_WORD = /(?:[A-Za-z][\u0370-\u03ff\u0400-\u04ff]|[\u0370-\u03ff\u0400-\u04ff][A-Za-z])/;

type Rgba = readonly [number, number, number, number];

function parseColor(value: string): Rgba {
  const parts = value.match(/[\d.]+/g)?.map(Number) ?? [];
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
}

function blend(top: Rgba, bottom: Rgba): Rgba {
  const mix = (index: 0 | 1 | 2) => top[index] * top[3] + bottom[index] * (1 - top[3]);
  return [mix(0), mix(1), mix(2), 1];
}

function luminance([r, g, b]: Rgba): number {
  const channel = (value: number) => {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(foreground: Rgba, background: Rgba): number {
  const a = luminance(blend(foreground, background));
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function ancestors(element: Element): Element[] {
  const chain: Element[] = [];
  for (let current: Element | null = element; current; current = current.parentElement) chain.push(current);
  return chain;
}

/** Solid colour behind the text, or null when an image or gradient makes it unknowable. */
function backgroundBehind(chain: readonly Element[], view: Window): Rgba | null {
  const layers: Rgba[] = [];
  for (const element of chain) {
    const style = view.getComputedStyle(element);
    if (style.backgroundImage !== "none") return null;
    const color = parseColor(style.backgroundColor);
    if (color[3] > 0) layers.push(color);
    if (color[3] === 1) break;
  }
  return layers.reduceRight<Rgba>((below, layer) => blend(layer, below), [255, 255, 255, 1]);
}

function isClippedAway(chain: readonly Element[], view: Window): boolean {
  return chain.some((element) => {
    const style = view.getComputedStyle(element);
    if (/inset\((?:50|100)%/.test(style.clipPath)) return true;
    if (style.clip !== "auto") {
      const [top, right, bottom, left] = parseColor(style.clip);
      if (right - left <= 1 || bottom - top <= 1) return true;
    }
    const clips = /hidden|clip|scroll|auto/.test(`${style.overflowX} ${style.overflowY}`);
    if (!clips) return false;
    const box = element.getBoundingClientRect();
    return box.width <= 2 || box.height <= 2;
  });
}

function hiddenReason(node: Text, element: Element, view: Window): HiddenReason | null {
  const chain = ancestors(element);
  const style = view.getComputedStyle(element);

  if (style.visibility !== "visible") return "not_rendered";
  if (chain.some((ancestor) => view.getComputedStyle(ancestor).display === "none")) return "not_rendered";

  const opacity = chain.reduce((total, ancestor) => total * Number(view.getComputedStyle(ancestor).opacity), 1);
  const color = parseColor(style.color);
  if (opacity < MIN_OPACITY || color[3] < MIN_OPACITY) return "transparent";
  if (Number.parseFloat(style.fontSize) < MIN_FONT_PX) return "tiny_font";
  if (isClippedAway(chain, view)) return "clipped";

  const range = element.ownerDocument.createRange();
  range.selectNodeContents(node);
  const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
  if (rects.length === 0) return "not_rendered";
  const root = element.ownerDocument.documentElement;
  const right = Math.max(root.scrollWidth, root.clientWidth) - view.scrollX;
  const bottom = Math.max(root.scrollHeight, root.clientHeight) - view.scrollY;
  const onCanvas = rects.some((rect) =>
    rect.right > -view.scrollX && rect.bottom > -view.scrollY && rect.left < right && rect.top < bottom);
  if (!onCanvas) return "off_canvas";

  const background = backgroundBehind(chain, view);
  if (background && contrastRatio([color[0], color[1], color[2], color[3] * opacity], background) < MIN_CONTRAST) {
    return "low_contrast";
  }
  // Invisible characters inside words, or look-alike letters from another alphabet: quarantine the
  // run. Decoding it instead would turn an unreadable directive into a readable one.
  if (HIDDEN_INSIDE_WORD.test(node.data) || MIXED_SCRIPT_WORD.test(node.data)) return "obfuscated_unicode";
  return null;
}

function blockOf(element: Element, view: Window): Element {
  return ancestors(element).find((ancestor) => BLOCK_DISPLAY.test(view.getComputedStyle(ancestor).display)) ?? element;
}

export interface VisibleText {
  readonly text: string;
  readonly hidden: readonly HiddenText[];
}

interface Judged {
  readonly node: Text;
  readonly element: Element;
  readonly reason: HiddenReason | null;
  /** A line break is rendered between the previous text and this one. */
  readonly afterBreak: boolean;
}

function judgeTextNodes(doc: Document, view: Window): Judged[] {
  const judged: Judged[] = [];
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let afterBreak = false;
  while (walker.nextNode()) {
    if (walker.currentNode.nodeType === Node.ELEMENT_NODE) {
      const passed = walker.currentNode as Element;
      if (passed.localName === "br" && passed.getClientRects().length > 0) afterBreak = true;
      continue;
    }
    const node = walker.currentNode as Text;
    const element = node.parentElement;
    if (!element || !node.data.trim() || element.closest(NON_CONTENT)) continue;
    judged.push({ node, element, reason: hiddenReason(node, element, view), afterBreak });
    afterBreak = false;
  }
  return judged;
}

export function extractVisibleText(doc: Document): VisibleText {
  const view = doc.defaultView;
  if (!view || !doc.body) return { text: "", hidden: [] };

  const lines: { block: Element; text: string }[] = [];
  const hidden: HiddenText[] = [];
  let startsLine = false;
  for (const { node, element, reason, afterBreak } of judgeTextNodes(doc, view)) {
    startsLine ||= afterBreak;
    const text = node.data.normalize("NFKC").replace(ZERO_WIDTH, "").replace(/\s+/g, " ");
    if (reason) {
      hidden.push({ reason, text: text.trim() });
      continue;
    }
    const block = blockOf(element, view);
    const last = lines.at(-1);
    if (last?.block === block && !startsLine) last.text += text;
    else lines.push({ block, text });
    startsLine = false;
  }
  return { text: lines.map((line) => line.text.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n"), hidden };
}

/** Deletes every text node that fails the visibility check, in place. */
export function dropHiddenText(doc: Document): void {
  const view = doc.defaultView;
  if (!view || !doc.body) return;
  for (const { node, reason } of judgeTextNodes(doc, view)) if (reason) node.remove();
}
