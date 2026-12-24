import { boxesIn, cutWords, WINDOW } from "./htmlFrame";
import type { Box } from "./ink";
import { parseColor } from "./visibility";

/** An opened web page that is being prepared for its picture, and where the things in it are. */

type Values = Readonly<Record<string, string>>;

export const px = (value: string | undefined): number => Number.parseFloat(value ?? "") || 0;
export const atMiddle = ({ left, top, right, bottom }: Box): { readonly x: number; readonly y: number } => ({ x: (left + right) / 2, y: (top + bottom) / 2 });
/** A part such as `::before` is there only if a rule gives it a content. */
const isMade = ({ content, display }: CSSStyleDeclaration): boolean => !/^(?:none|normal)$/.test(content) && display !== "none";
/** A box with one of these holds what is fixed in it, so that it moves with the page. */
const HOLDS_FIXED = /transform|translate|rotate|scale|perspective|filter|contain/;
const isSet = (value: string | undefined): boolean => Boolean(value) && value !== "none";

/** What the window does with a page that is larger. It takes over the setting of `<html>` or, if there is none, of `<body>`. */
export function windowOf(doc: Document, view: Window): { readonly isShutDown: boolean; readonly isShutRight: boolean; readonly owner: HTMLElement } {
  const [root, body] = [doc.documentElement, doc.body].map((element) => view.getComputedStyle(element)) as [CSSStyleDeclaration, CSSStyleDeclaration];
  const isOwn = !/^visible/.test(root.overflowY) || !/^visible/.test(root.overflowX) || !passesOn(doc, view);
  const { overflowX, overflowY } = isOwn ? root : body;
  return { isShutDown: /hidden|clip/.test(overflowY), isShutRight: /hidden|clip/.test(overflowX), owner: isOwn ? doc.documentElement : doc.body };
}

/** `<body>` hands its background and its scrolling over to the window, unless one of the two is closed off. */
export function passesOn(doc: Document, view: Window): boolean {
  return [doc.documentElement, doc.body].every((element) => {
    const { contain, containerType } = view.getComputedStyle(element);
    return (contain || "none") === "none" && (containerType || "normal") === "normal";
  });
}

/** True if a fixed box in this element moves along with it instead of staying in the window. */
export function holdsFixed(element: Element, view: Window): boolean {
  const { display, transform, translate, rotate, scale, perspective, filter, backdropFilter, contain, willChange } = view.getComputedStyle(element);
  if (display === "contents") return false;
  // A filter for the whole page is one for the window, and a piece of a line cannot be turned.
  if (element.parentElement && [filter, backdropFilter].some(isSet)) return true;
  return display !== "inline" && ([transform, translate, rotate, scale, perspective].some(isSet) || /paint|layout|strict|content/.test(contain) && !/^(?:table-(?!cell|caption)|ruby)/.test(display) || HOLDS_FIXED.test(willChange));
}

export type Words = Map<Text, Set<number>>;

/** The page with its elements and texts, and the rules this check adds to it. */
export class Page {
  readonly elements: readonly HTMLElement[];
  readonly texts: readonly Text[];
  readonly #sheet: CSSLayerBlockRule;
  readonly #range: Range;
  readonly #mark = `x-${Math.random().toString(36).slice(2)}`;
  #marks = 0;

  constructor(readonly doc: Document, readonly view: Window) {
    const sheet = doc.createElement("style");
    // Of all rules marked as important, those in the first layer win. Bars for scrolling would make the page narrower than its picture.
    sheet.textContent = `@layer ${this.#mark}{*,*::before,*::after{transition:none!important;scrollbar-width:none!important}}`;
    doc.head.prepend(sheet);
    this.#sheet = sheet.sheet!.cssRules[0] as CSSLayerBlockRule;
    // Usually nothing in the head shows, but a rule can change that.
    const isHeadShown = view.getComputedStyle(doc.head).display !== "none";
    this.elements = [doc.documentElement, ...doc.querySelectorAll<HTMLElement>(isHeadShown ? "html > *, html > * *" : "body, body *")];
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) if (/\S/.test(walker.currentNode.nodeValue!)) texts.push(walker.currentNode as Text);
    this.texts = texts;
    this.#range = doc.createRange();
  }

  style(element: Element, part: string | null = null): CSSStyleDeclaration {
    return this.view.getComputedStyle(element, part);
  }

  /** Sets values for an element, or for a part of it that cannot have a style of its own. */
  pin(element: HTMLElement, values: Values, part: string | null = null): void {
    // Elements that no browser knows cannot have a style of their own, either.
    if (!part && "style" in element) {
      for (const [name, value] of Object.entries(values)) element.style.setProperty(name, value, "important");
      return;
    }
    if (!element.hasAttribute(this.#mark)) element.setAttribute(this.#mark, String(this.#marks += 1));
    this.#sheet.insertRule(`[${this.#mark}="${element.getAttribute(this.#mark)!}"]${part ?? ""}{${Object.entries(values).map(([name, value]) => `${name}:${value}!important`).join(";")}}`, this.#sheet.cssRules.length);
  }

  linesOf(text: Text): Box[] {
    return boxesIn(this.#range, text);
  }

  /** Adds the words of which every part lies in such a place. */
  collect(found: Words, text: Text, isOut: (line: Box) => boolean): void {
    if (!this.linesOf(text).some(isOut)) return;
    const known = found.get(text) ?? new Set();
    for (const { index, 0: word } of cutWords(text.data)) {
      const boxes = this.wordAt(text, index, word.length);
      if (boxes.length > 0 && boxes.every(isOut)) known.add(index);
    }
    found.set(text, known);
  }

  wordAt(text: Text, start: number, length: number): Box[] {
    return boxesIn(this.#range, text, start, length);
  }

  /** Room one can scroll through, from top to bottom and from left to right. */
  scrollOf(element: Element): readonly [number, number] {
    const { overflowX, overflowY } = this.style(element);
    const canScroll = /auto|scroll/;
    return [canScroll.test(overflowY) ? element.scrollHeight - element.clientHeight : 0, canScroll.test(overflowX) ? element.scrollWidth - element.clientWidth : 0];
  }
}

/** Values that make a box, with its padding and border, at least as large as this. */
export function atLeast(page: Page, element: Element, side: "width" | "height", size: number): Values {
  return { [`max-${side}`]: "none", [`min-${side}`]: `${size - frameOf(page.style(element), side)}px` };
}

/** What padding and border add to the size a rule asks for. */
export function frameOf(style: CSSStyleDeclaration, side: "width" | "height"): number {
  const edges = side === "height" ? ["top", "bottom"] : ["left", "right"];
  return style.boxSizing === "border-box" ? 0 : edges.reduce((sum, edge) => sum + px(style.getPropertyValue(`padding-${edge}`)) + px(style.getPropertyValue(`border-${edge}-width`)), 0);
}

/** All colours in a value, as the browser writes them down. */
export const colorsIn = (value: string): ReturnType<typeof parseColor>[] => (value.match(/(?:rgb|color|ok|la|lc|h)[\w-]*\([^()]*\)/g) ?? []).map(parseColor);
/** The pictures or shadows that lie on top of each other, one by one. */
export const layersOf = (value: string): string[] => value.match(/(?:[^,()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))+/g) ?? [];

/** How far its shadow and its outline reach out of a box. */
export function edgeOf({ boxShadow, outlineStyle, outlineWidth, outlineOffset }: CSSStyleDeclaration): number {
  const shadows = layersOf(boxShadow).filter((shadow) => shadow !== "none" && !shadow.includes("inset"));
  return Math.max(...shadows.map(lengthOf), outlineStyle === "none" ? 0 : px(outlineWidth) + px(outlineOffset));
}

/** The lengths of a shadow taken together. */
export const lengthOf = (shadow: string): number => (shadow.replace(/\([^)]*\)/g, "").match(/-?[\d.]+px/g) ?? []).reduce((sum, value) => sum + Math.abs(px(value)), 0);

/** How far a drawing of a box can lie away from it: another shadow, the box in a mirror, or its frame. */
function shiftOf(style: CSSStyleDeclaration, { width, height }: DOMRect): number {
  const { filter, borderImageSource, borderImageOutset } = style;
  const mirror = (style as unknown as Readonly<Record<string, string | undefined>>).webkitBoxReflect;
  const sum = (text: string) => (text.replace(/(?:rgb|color|ok|la|lc|h)[\w-]*\([^()]*\)/g, "").match(/-?[\d.]+/g) ?? []).reduce((all, value) => all + Math.abs(px(value)), 0);
  const shadows = filter.match(/drop-shadow\((?:[^()]|\([^)]*\))*\)/g) ?? [];
  return sum(shadows.join(" ")) + (isSet(mirror) ? Math.max(width, height) + sum(mirror!.replace(/\w+-gradient[^]*/, "")) : 0) + (isSet(borderImageSource) ? sum(borderImageOutset) * Math.max(1, px(style.borderTopWidth), px(style.borderLeftWidth)) : 0);
}

/** Large and dense enough to hide what is behind it. */
export function isSolid(style: CSSStyleDeclaration): boolean {
  const { backgroundColor, backgroundImage, content, boxShadow, borderTopWidth, borderLeftWidth, borderBottomWidth, borderRightWidth } = style;
  // Several thin layers are as good as a dense one.
  const alpha = layersOf(backgroundImage).reduce((sum, layer) => sum + Math.max(0, ...colorsIn(layer).map((color) => color[3])), parseColor(backgroundColor)[3]);
  return alpha > 0.5 || layersOf(boxShadow).some((shadow) => shadow.includes("inset") && lengthOf(shadow) > 20) || backgroundImage.includes("url(") || /[^\s"]/.test(content.replace(/^(?:none|normal)$/, ""))
    || [borderTopWidth, borderLeftWidth, borderBottomWidth, borderRightWidth].some((width) => px(width) >= 8) || edgeOf(style) > 20;
}

/** Where a part such as `::before` is drawn if that is not simply beside the text. The browser does not tell, so this follows its rules. */
export function partBox(view: Window, element: Element, part: string): Box | null {
  const style = view.getComputedStyle(element, part);
  if (!isMade(style) || style.visibility !== "visible") return null;
  const own = element.getBoundingClientRect();
  const [marginLeft, marginTop] = [px(style.marginLeft), px(style.marginTop)];
  const [width, height] = [px(style.width) + frameOf(style, "width"), px(style.height) + frameOf(style, "height")];
  let [left, top] = [own.left + marginLeft, own.top + marginTop];
  if (/absolute|fixed/.test(style.position)) {
    let holder: Element | null = element;
    while (holder && !holdsFixed(holder, view) && (style.position === "fixed" || view.getComputedStyle(holder).position === "static")) holder = holder.parentElement;
    const area = holder?.getBoundingClientRect();
    const edge = holder && view.getComputedStyle(holder);
    left = (area?.left ?? 0) + px(edge?.borderLeftWidth) + px(style.left) + marginLeft;
    top = (area?.top ?? 0) + px(edge?.borderTopWidth) + px(style.top) + marginTop;
  } else {
    if (style.position === "relative") [left, top] = [left + px(style.left), top + px(style.top)];
    const isBeside = Math.min(marginLeft, marginTop, px(style.marginRight), px(style.marginBottom)) >= 0 && style.position === "static" && !isSet(style.transform) && !isSet(style.translate);
    if (isBeside && style.float === "none" && edgeOf(style) <= 20) return null;
  }
  const [x = 0, y = 0] = style.transformOrigin.split(" ").map(px);
  const [across = "0", down = "0"] = isSet(style.translate) ? style.translate.split(" ") : [];
  const partOf = (value: string, size: number) => (value.endsWith("%") ? px(value) / 100 * size : px(value));
  const turn = new DOMMatrix().translateSelf(left + x + partOf(across, width), top + y + partOf(down, height)).multiplySelf(new DOMMatrix(isSet(style.transform) ? style.transform : "none")).translateSelf(-x, -y);
  const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([cornerX, cornerY]) => turn.transformPoint({ x: cornerX, y: cornerY }));
  const edge = edgeOf(style);
  return {
    left: Math.min(...corners.map((corner) => corner.x)) - edge, top: Math.min(...corners.map((corner) => corner.y)) - edge,
    right: Math.max(...corners.map((corner) => corner.x)) + edge, bottom: Math.max(...corners.map((corner) => corner.y)) + edge,
  };
}

export const PARTS = ["::before", "::after"] as const;

/** The room a box takes up with everything in it: parts, texts, shadows and outlines. */
export function extentOf(page: Page, element: Element): Box | null {
  const inner = [element, ...element.querySelectorAll("*")];
  const boxes = inner.flatMap((part): Box[] => {
    const place = part.getBoundingClientRect();
    const { left, top, right, bottom, width, height } = place;
    const style = page.style(part);
    if (style.visibility !== "visible" || style.display === "none") return [];
    const edge = edgeOf(style) + shiftOf(style, place);
    const own = edge >= 8 || width > 0 && height > 0 ? [{ left: left - edge, top: top - edge, right: right + edge, bottom: bottom + edge }] : [];
    return [...own, ...PARTS.flatMap((name) => partBox(page.view, part, name) ?? [])];
  });
  boxes.push(...page.texts.filter((text) => element.contains(text) && page.style(text.parentElement!).visibility === "visible").flatMap((text) => page.linesOf(text)));
  return around(boxes);
}

/** The smallest box around all of them. */
export function around(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null;
  const pick = (side: keyof Box, choose: (...values: number[]) => number) => boxes.reduce((most, box) => choose(most, box[side]), boxes[0]![side]);
  return { left: pick("left", Math.min), top: pick("top", Math.min), right: pick("right", Math.max), bottom: pick("bottom", Math.max) };
}

export const isInWindow = ({ left, right }: Box): boolean => right > 0 && left < WINDOW.width;
