import type { HiddenReason, HiddenText } from "./types";

/**
 * Decides, text node by text node, whether a person looking at the rendered page could read it.
 * It needs a real browser: visibility is a property of layout and computed style, not of markup.
 */

const MIN_FONT_PX = 6;
/** Same limit as for PDF files: light grey print is still readable, near-white is not. */
const MIN_CONTRAST = 2;
const MIN_OPACITY = 0.15;
/** Share of a text that has to be neither cut off nor covered. */
const MIN_OPEN = 0.5;
const PICTURES = "img,video,canvas,svg,iframe,object,embed";
export const NON_CONTENT = "script,style,template,noscript,head,title,svg";
export const BLOCK_DISPLAY = /^(block|flex|grid|list-item|table|table-row|table-cell|flow-root)$/;

const ZERO_WIDTH = /[\u00ad\u200b-\u200f\u2060-\u2064\ufeff]/g;
const HIDDEN_INSIDE_WORD = /[A-Za-z][\u00ad\u200b-\u200f\u2060-\u2064\ufeff]+[A-Za-z]/;
const MIXED_SCRIPT_WORD = /(?:[A-Za-z][\u0370-\u03ff\u0400-\u04ff]|[\u0370-\u03ff\u0400-\u04ff][A-Za-z])/;

type Rgba = readonly [number, number, number, number];

const palette = new Map<string, Rgba>();

/** Browsers report most colours as `rgb()`, but keep newer notations such as `oklch()`. A canvas knows them all. */
export function parseColor(value: string): Rgba {
  if (/^rgba?\(/.test(value)) {
    const parts = value.match(/[\d.]+/g)?.map(Number) ?? [];
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
  }
  const known = palette.get(value);
  if (known) return known;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return [0, 0, 0, 1];
  context.fillStyle = value;
  context.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data;
  const color: Rgba = [r, g, b, a / 255];
  palette.set(value, color);
  return color;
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

const COLORS = /(?:rgba?|oklch|oklab|lch|lab|color)\([^()]*\)/g;

/** Colours of a gradient, or null if a picture is involved. */
function gradientColors(image: string): Rgba[] | null {
  return /url\(|image-set|element\(|paint\(/.test(image) ? null : [...image.matchAll(COLORS)].map(([color]) => parseColor(color));
}

/** Colours behind the text. More than one for a gradient, null when a picture makes them unknowable. */
function backgroundsBehind(layersBehind: readonly Element[], view: Window): Rgba[] | null {
  const layers: Rgba[] = [];
  let grounds: Rgba[] = [[255, 255, 255, 1]];
  for (const element of layersBehind) {
    const style = view.getComputedStyle(element);
    if (element.matches(PICTURES)) return null;
    if (style.backgroundImage !== "none" && !/text/.test(style.backgroundClip)) {
      const colors = gradientColors(style.backgroundImage);
      if (!colors || colors.length === 0) return null;
      grounds = colors.map((color) => blend(color, [255, 255, 255, 1]));
      break;
    }
    const color = parseColor(style.backgroundColor);
    if (color[3] > 0) layers.push(color);
    if (color[3] === 1) break;
  }
  return grounds.map((ground) => layers.reduceRight<Rgba>((below, layer) => blend(layer, below), ground));
}

/** Clips such as `rect(0, 0, 0, 0)`, `inset(50%)` and boxes of one pixel, the usual ways to write for screen readers only. */
function isClippedAway(chain: readonly Element[], view: Window): boolean {
  return chain.some((element) => {
    const style = view.getComputedStyle(element);
    if (/inset\((?:50|100)%/.test(style.clipPath)) return true;
    if (style.clip !== "auto") {
      const [top = 0, right = 0, bottom = 0, left = 0] = style.clip.match(/-?[\d.]+/g)?.map(Number) ?? [];
      if (right - left <= 1 || bottom - top <= 1) return true;
    }
    const clips = /hidden|clip|scroll|auto/.test(`${style.overflowX} ${style.overflowY}`);
    if (!clips) return false;
    const box = element.getBoundingClientRect();
    return box.width <= 2 || box.height <= 2;
  });
}

const OPAQUE = 0.5;

function isOpaque(style: CSSStyleDeclaration): boolean {
  if (Number(style.opacity) < OPAQUE || style.visibility !== "visible") return false;
  return parseColor(style.backgroundColor)[3] >= OPAQUE || (style.backgroundImage !== "none" && !/text/.test(style.backgroundClip));
}

/** A `::before` or `::after` box laid over the text. Its place is not known, only its size. */
function hasCover(element: Element, rect: DOMRect, view: Window): boolean {
  return ["::before", "::after"].some((pseudo) => {
    const style = view.getComputedStyle(element, pseudo);
    return style.content !== "none" && style.content !== "normal" && /absolute|fixed/.test(style.position) && !style.zIndex.startsWith("-")
      && Number.parseFloat(style.width) >= rect.width * 0.8 && Number.parseFloat(style.height) >= rect.height * 0.8 && isOpaque(style);
  });
}

const isTurned = (element: Element, view: Window): boolean => {
  const [, b = 0, c = 0] = view.getComputedStyle(element).transform.match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? [];
  return Math.abs(b) > 0.01 || Math.abs(c) > 0.01;
};

/** One can scroll to text in a box like this. Boxes too small to notice do not count. */
const isScrollable = (element: Element, view: Window): boolean => {
  const { overflowX, overflowY } = view.getComputedStyle(element);
  const isLarger = /auto|scroll/.test(overflowY) && element.scrollHeight > element.clientHeight
    || /auto|scroll/.test(overflowX) && element.scrollWidth > element.clientWidth;
  return isLarger && element.clientHeight >= 100 && element.clientWidth >= 100;
};

interface Probe {
  /** Share of the text one can get at. */
  readonly open: number;
  /** What lies behind it, from top to bottom. */
  readonly behind: readonly Element[];
}

/**
 * Asks the browser what lies at some points of the text. That respects stacking, `clip-path` and boxes that cut
 * off their content. Null if the text is outside the window or in a part one has to scroll to.
 */
function probe(rects: readonly DOMRect[], element: Element, chain: readonly Element[], view: Window): Probe | null {
  const doc = element.ownerDocument;
  // The box around turned text is mostly empty, but its middle is always on the text.
  const parts = chain.some((ancestor) => isTurned(ancestor, view)) ? [0.5] : [0.1, 0.3, 0.5, 0.7, 0.9];
  let points = 0;
  let open = 0;
  let behind: readonly Element[] = chain;
  for (const rect of rects) {
    for (const part of parts) {
      const x = rect.left + rect.width * part;
      const y = rect.top + rect.height / 2;
      if (x < 0 || y < 0 || x >= view.innerWidth || y >= view.innerHeight) continue;
      points += 1;
      const stack = doc.elementsFromPoint(x, y);
      const own = stack.findIndex((layer) => layer === element || element.contains(layer));
      if (own === -1) continue;
      const isCovered = stack.slice(0, own).some((layer) =>
        !layer.contains(element) && (layer.matches(PICTURES) || isOpaque(view.getComputedStyle(layer))) || hasCover(layer, rect, view));
      if (isCovered || hasCover(element, rect, view)) continue;
      open += 1;
      behind = stack.slice(own);
    }
  }
  if (points === 0 || open < points * MIN_OPEN && chain.some((ancestor) => isScrollable(ancestor, view))) return null;
  return { open: open / points, behind };
}

/** Colours of the letters: a fill, an outline, or a background that shows only through them. */
function inksOf(element: Element, view: Window): Rgba[] {
  const style = view.getComputedStyle(element);
  const inks = [parseColor(style.webkitTextFillColor || style.color)];
  if (Number.parseFloat(style.webkitTextStrokeWidth) > 0) inks.push(parseColor(style.webkitTextStrokeColor));
  if (/text/.test(`${style.backgroundClip} ${style.webkitBackgroundClip}`)) {
    inks.push(parseColor(style.backgroundColor));
    inks.push(...gradientColors(style.backgroundImage) ?? []);
  }
  return inks;
}

/** Pictures and effects change how text looks in ways that styles do not tell. */
function hasEffects(chain: readonly Element[], view: Window): boolean {
  return chain.some((element) => {
    const style = view.getComputedStyle(element);
    return /brightness|contrast|invert|blur|url|saturate/.test(style.filter) || style.mixBlendMode !== "normal"
      || (style.maskImage || "none") !== "none";
  });
}

export function hiddenReason(node: Text, element: Element, view: Window, quarantine: boolean): HiddenReason | "unsure" | null {
  const chain = ancestors(element);
  const style = view.getComputedStyle(element);

  if (style.visibility !== "visible") return "not_rendered";
  if (chain.some((ancestor) => view.getComputedStyle(ancestor).display === "none")) return "not_rendered";
  if (element.checkVisibility && !element.checkVisibility()) return "not_rendered";

  const opacity = chain.reduce((total, ancestor) => {
    const own = view.getComputedStyle(ancestor);
    const filter = /opacity\(([\d.]+)(%?)\)/.exec(own.filter);
    const mask = gradientColors(own.maskImage || "none") ?? [];
    return total * Number(own.opacity) * (filter ? Number(filter[1]) / (filter[2] ? 100 : 1) : 1)
      * (mask.length > 0 ? Math.max(...mask.map((color) => color[3])) : 1);
  }, 1);
  const inks = inksOf(element, view);
  if (opacity < MIN_OPACITY || inks.every((ink) => ink[3] < MIN_OPACITY)) return "transparent";
  if (Number.parseFloat(style.fontSize) < MIN_FONT_PX) return "tiny_font";
  if (isClippedAway(chain, view)) return "clipped";

  const range = element.ownerDocument.createRange();
  range.selectNodeContents(node);
  const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
  if (rects.length === 0) return "not_rendered";
  // Shrunk by a transform. Lines are always higher than the letters in them.
  if (rects.every((rect) => rect.height < MIN_FONT_PX)) return "tiny_font";
  const root = element.ownerDocument.documentElement;
  const right = Math.max(root.scrollWidth, root.clientWidth) - view.scrollX;
  const bottom = Math.max(root.scrollHeight, root.clientHeight) - view.scrollY;
  const onCanvas = rects.some((rect) =>
    rect.right > -view.scrollX && rect.bottom > -view.scrollY && rect.left < right && rect.top < bottom);
  if (!onCanvas) return "off_canvas";
  const probed = probe(rects, element, chain, view);
  if (probed && probed.open < MIN_OPEN) return "clipped";

  const grounds = backgroundsBehind(probed?.behind ?? chain, view);
  if (grounds && inks.every((ink) => grounds.every((ground) => contrastRatio([ink[0], ink[1], ink[2], ink[3] * opacity], ground) < MIN_CONTRAST))) {
    return "low_contrast";
  }
  // Invisible characters inside words, or look-alike letters from another alphabet: quarantine the
  // run. Decoding it instead would turn an unreadable directive into a readable one.
  if (quarantine && (HIDDEN_INSIDE_WORD.test(node.data) || MIXED_SCRIPT_WORD.test(node.data))) return "obfuscated_unicode";
  return grounds === null || hasEffects(chain, view) ? "unsure" : null;
}

function blockOf(element: Element, view: Window): Element {
  return ancestors(element).find((ancestor) => BLOCK_DISPLAY.test(view.getComputedStyle(ancestor).display)) ?? element;
}

export interface VisibleText {
  readonly text: string;
  readonly hidden: readonly HiddenText[];
  /** Some text stands on a picture or has an effect, so it only probably shows. */
  readonly isUnsure: boolean;
}

interface Judged {
  readonly node: Text;
  readonly element: Element;
  readonly reason: HiddenReason | null;
  readonly isUnsure: boolean;
  /** A line break is rendered between the previous text and this one. */
  readonly afterBreak: boolean;
}

function judgeTextNodes(doc: Document, view: Window, quarantine: boolean): Judged[] {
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
    const reason = hiddenReason(node, element, view, quarantine);
    judged.push({ node, element, reason: reason === "unsure" ? null : reason, isUnsure: reason === "unsure", afterBreak });
    afterBreak = false;
  }
  return judged;
}

/**
 * `quarantine` also leaves out words with invisible characters or mixed alphabets. A person can read those, so
 * a check of what is hidden passes them on.
 */
export function extractVisibleText(doc: Document, quarantine = true): VisibleText {
  const view = doc.defaultView;
  if (!view || !doc.body) return { text: "", hidden: [], isUnsure: false };

  const lines: { block: Element; text: string }[] = [];
  const hidden: HiddenText[] = [];
  let startsLine = false;
  const judged = judgeTextNodes(doc, view, quarantine);
  for (const { node, element, reason, afterBreak } of judged) {
    startsLine ||= afterBreak;
    const text = (quarantine ? node.data.normalize("NFKC").replace(ZERO_WIDTH, "") : node.data).replace(/\s+/g, " ");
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
  return {
    text: lines.map((line) => line.text.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n"),
    hidden,
    isUnsure: judged.some((entry) => entry.isUnsure),
  };
}

/** Deletes every text node that fails the visibility check, in place. */
export function dropHiddenText(doc: Document): void {
  const view = doc.defaultView;
  if (!view || !doc.body) return;
  for (const { node, reason } of judgeTextNodes(doc, view, true)) if (reason) node.remove();
}
