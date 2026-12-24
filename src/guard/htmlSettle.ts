import { rulesOf } from "./htmlRules";
import { overlapShare, type Box } from "./ink";

/**
 * Brings an opened web page into the state in which a person can have read all of it: animations are over, boxes
 * one can scroll are as high as their content, and what stays in the window while scrolling is as high as the page.
 */

/** Size of the window the page is opened in, like on an ordinary laptop. */
export const WINDOW = { width: 1440, height: 900 } as const;
/** Up to here, a page that is a bit too wide still shows on a common large screen. */
export const MAX_RIGHT = 1920;

/** A person looks at a page for at least this long, in seconds. */
const PATIENCE = 30;
/** How many moments of an animation without an end are compared. */
const MOMENTS = 24;
/** More boxes to scroll than any CV has. */
const MAX_BOXES = 300;
export const FORM_VALUES = "textarea,select,datalist";
/** Stronger than any rule of the page. */
const STRONG = ":not(#a#a#a#a#a)";

export interface Settled {
  /** Texts that no scrolling brings into the window. */
  readonly lost: ReadonlySet<Text>;
  /** Lies in a part of a box that one has to scroll sideways to. In the picture other things can be there. */
  readonly isAside: (element: Element, left: number) => boolean;
  /** Boxes that stay in the window while the page moves behind them. Empty if the page does not move. */
  readonly bars: readonly Element[];
  /** Boxes that turn their back to the reader and are set not to show it. The picture would show it. */
  readonly backs: readonly HTMLElement[];
  /** What of it shows depends on what lies in front of what in space, which the picture does not know. */
  readonly isInSpace: (element: Element) => boolean;
  /** An animation without an end keeps changing this place, or its colours. */
  readonly keepsMoving: (element: Element) => boolean;
  /** Something may look different in a normal tab. */
  readonly isUnsure: boolean;
}

type Values = Readonly<Record<string, string>>;

const px = (value: string): number => Number.parseFloat(value) || 0;
const seconds = (value: string): number => (/ms$/.test(value) ? px(value) / 1000 : px(value));
/** A row of labels that one can push sideways may be as low as one line. */
const isNoticeable = ({ clientHeight, clientWidth }: Element, least = 40): boolean => clientHeight >= least && clientWidth >= 100;
/** A part such as `::before` is there only if a rule gives it a content. */
const isMade = ({ content }: CSSStyleDeclaration): boolean => !/^(?:none|normal)$/.test(content);
const isFull = ({ top, bottom }: Pick<Box, "top" | "bottom">): boolean => top <= 0 && bottom >= WINDOW.height;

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

/** What the steps below share. */
class Page {
  readonly elements: readonly HTMLElement[];
  readonly texts: readonly Text[];
  readonly #sheet: HTMLStyleElement;
  readonly #range: Range;
  readonly #mark = `x-${Math.random().toString(36).slice(2)}`;
  #marks = 0;

  constructor(doc: Document, readonly view: Window) {
    this.#sheet = doc.createElement("style");
    // Bars for scrolling would make the page narrower than its picture.
    this.#sheet.textContent = ["", "::before", "::after"].map((part) => `*${STRONG}${part}`).join(",") + "{transition:none!important;scrollbar-width:none!important}";
    doc.head.append(this.#sheet);
    this.elements = [doc.body, ...doc.body.querySelectorAll<HTMLElement>("*")];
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
    if (!part) {
      for (const [name, value] of Object.entries(values)) element.style.setProperty(name, value, "important");
      return;
    }
    if (!element.hasAttribute(this.#mark)) element.setAttribute(this.#mark, String(this.#marks += 1));
    this.#sheet.append(`[${this.#mark}="${element.getAttribute(this.#mark)!}"]${STRONG}${part}{${Object.entries(values).map(([name, value]) => `${name}:${value}!important`).join(";")}}`);
  }

  /** True if this holds for every line of a text that takes up room. */
  isEvery(text: Text, holds: (line: DOMRect) => boolean): boolean {
    this.#range.selectNodeContents(text);
    const lines = [...this.#range.getClientRects()].filter(({ width, height }) => width > 0 && height > 0);
    return lines.length > 0 && lines.every(holds);
  }
}

export function settle(doc: Document, view: Window): Settled {
  const page = new Page(doc, view);
  const { isShutDown, isShutRight } = windowOf(doc, view);
  const moving = stopAnimations(page, doc);
  const hasHighSticker = unstick(page);
  const pinned = page.elements.filter((element) => page.style(element).position === "fixed");
  const { below, aside } = findUnreachable(page, pinned, isShutDown, isShutRight);
  const { tall, wide, cut, isEach } = openBoxes(page, pinned, isShutDown);
  const lost = new Set([...aside, ...cut, ...below.filter((text) => !tall.some((box) => box.contains(text)))]);
  const height = doc.documentElement.scrollHeight;
  const { bars, isUnsure } = isShutDown || height <= WINDOW.height + 1 ? { bars: [], isUnsure: false } : holdBars(page, pinned, height);

  const turned = page.elements.filter((element) => {
    const { transform, rotate, scale, translate } = page.style(element);
    return /3d/.test(transform) || /[xy]|\d \d/.test(rotate) || /^\S+ \S+ \S/.test(scale) || /^\S+ \S+ \S/.test(translate);
  });
  const inSpace = turned.map((element) => element.parentElement!).filter((outer, index) => page.style(outer).transformStyle === "preserve-3d" && Math.abs(spaceOf(turned[index]!, view).m43) > 0.01);
  const backs = turned.length === 0 ? [] : page.elements.filter((element) => page.style(element).backfaceVisibility === "hidden" && showsBack(element, view));
  return {
    lost, bars, backs,
    isUnsure: isUnsure || hasHighSticker || !isEach
      // Here everything is at its goal at once. A slow change could keep a text out of sight for hours.
      || rulesOf(doc).some((rule) => rule.constructor.name === "CSSStartingStyleRule")
      || [...doc.querySelectorAll("style,[style]")].some((element) => /\dcq(?:h|b|m)/i.test((element.getAttribute("style") ?? element.textContent!).replace(/url\([^)]*\)/g, ""))),
    isAside: (element, left) => wide.some(({ box, right }) => left >= right - 1 && box.contains(element)),
    isInSpace: (element) => inSpace.some((box) => box.contains(element)),
    keepsMoving: (element) => moving.some((box) => box.contains(element)),
  };
}

/** Returns the elements that never come to rest in one place, or in one colour. */
function stopAnimations(page: Page, doc: Document): HTMLElement[] {
  const touched = touchedBy(doc);
  return page.elements.filter((element) => {
    let isMoving = false;
    for (const part of [null, "::before", "::after"]) {
      const style = page.style(element, part);
      if (style.animationName === "none" || part && !isMade(style)) continue;
      const isEndless = freeze(style, (values) => page.pin(element, values, part));
      isMoving ||= isEndless && !part && style.animationName.split(", ").some((name) => touched.get(name));
    }
    return isMoving;
  });
}

/** Puts what sticks to an edge of the window in its own place. Returns true if something could cover what follows. */
function unstick(page: Page): boolean {
  let isUnsure = false;
  for (const element of page.elements) {
    const { contentVisibility, position, marginBottom } = page.style(element);
    if (contentVisibility === "auto") page.pin(element, { "content-visibility": "visible" });
    if (position !== "sticky") continue;
    isUnsure ||= element.offsetHeight >= 200 && px(marginBottom) < -20;
    page.pin(element, { position: "relative", inset: "auto" });
  }
  return isUnsure;
}

/** Texts beyond an edge of the window over which one cannot scroll. */
function findUnreachable(page: Page, pinned: readonly Element[], isShutDown: boolean, isShutRight: boolean): { readonly below: Text[]; readonly aside: Text[] } {
  const isPinned = (text: Text) => pinned.some((box) => box.contains(text));
  const below = page.texts.filter((text) => (isShutDown || isPinned(text)) && page.isEvery(text, ({ top }) => top >= WINDOW.height));
  const aside = page.texts.filter((text) => (isShutRight || isPinned(text)) && page.isEvery(text, ({ left }) => left >= WINDOW.width));
  if (aside.length === 0) return { below, aside };
  // It may show in a larger window.
  const frame = page.view.frameElement as HTMLElement;
  frame.style.width = `${MAX_RIGHT}px`;
  const still = aside.filter((text) => page.isEvery(text, ({ left }) => left >= MAX_RIGHT));
  frame.style.width = `${WINDOW.width}px`;
  return { below, aside: still };
}

interface Opened {
  readonly tall: readonly HTMLElement[];
  readonly wide: readonly { readonly box: HTMLElement; readonly right: number }[];
  /** Texts beside these boxes that stay cut off. */
  readonly cut: readonly Text[];
  /** False if there were too many. */
  readonly isEach: boolean;
}

/** Gives every box one can scroll the size of its content. */
function openBoxes(page: Page, pinned: readonly Element[], isShutDown: boolean): Opened {
  const wide: { readonly box: HTMLElement; readonly right: number }[] = [];
  const tall: HTMLElement[] = [];
  const cut: Text[] = [];
  for (const element of page.elements) {
    const { overflowX, overflowY } = page.style(element);
    const isTall = /auto|scroll/.test(overflowY) && element.scrollHeight > element.clientHeight + 1;
    const isWide = /auto|scroll/.test(overflowX) && element.scrollWidth > element.clientWidth + 1;
    const least = isTall ? 40 : 14;
    if (!isTall && !isWide || !isNoticeable(element, least) || element.matches(FORM_VALUES)) continue;
    // The boxes around it must show it, too, and so must the window if it does not move.
    const box = element.getBoundingClientRect();
    const frames: HTMLElement[] = [];
    for (let outer = element.parentElement; outer; outer = outer.parentElement) if (/hidden|clip/.test(page.style(outer).overflow)) frames.push(outer);
    if (!frames.every((outer) => isNoticeable(outer, least) && overlapShare(box, outer.getBoundingClientRect()) >= 0.5)) continue;
    const isHeld = (isShutDown || pinned.some((bar) => bar.contains(element))) && !tall.some((outer) => outer.contains(element));
    if (isHeld && overlapShare(box, { left: 0, top: 0, right: WINDOW.width, bottom: WINDOW.height }) < 0.5) continue;
    if (tall.length + wide.length >= MAX_BOXES) return { tall, wide, cut, isEach: false };
    if (isTall) {
      tall.push(element);
      heighten(page, element);
    }
    if (!isWide) continue;
    const edges = frames.map((outer) => outer.getBoundingClientRect());
    wide.push({ box: element, right: Math.min(box.right, ...edges.map(({ right }) => right)) });
    for (const [index, outer] of frames.entries()) {
      const { left, right } = edges[index]!;
      cut.push(...page.texts.filter((text) => outer.contains(text) && !element.contains(text) && page.isEvery(text, (line) => line.left >= right || line.right <= left)));
      page.pin(outer, { "overflow-x": "visible", "overflow-y": "clip" });
    }
    page.pin(element, { overflow: "visible", ...atLeast(page, element, "width", element.offsetWidth + element.scrollWidth - element.clientWidth) });
  }
  return { tall, wide, cut, isEach: true };
}

/**
 * Makes what fills the window as high as the page, because it is there at every place of the page. Returns the
 * smaller boxes, and whether something with a text in it may go on covering the page.
 */
function holdBars(page: Page, pinned: readonly HTMLElement[], height: number): { readonly bars: HTMLElement[]; readonly isUnsure: boolean } {
  for (const element of page.elements) {
    for (const part of ["::before", "::after"]) {
      const style = page.style(element, part);
      if (style.position !== "fixed" || !isMade(style) || !isFull({ top: px(style.top), bottom: px(style.top) + px(style.height) })) continue;
      page.pin(element, { bottom: "auto", "min-height": `${height}px`, "max-height": "none" }, part);
    }
  }
  const bars: HTMLElement[] = [];
  let isUnsure = false;
  for (const element of pinned) {
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0 || bars.some((bar) => bar.contains(element))) continue;
    if (!isFull(box)) bars.push(element);
    else if (!/\S/.test(element.textContent!)) page.pin(element, { top: page.style(element).top, bottom: "auto", ...atLeast(page, element, "height", height) });
    else isUnsure ||= page.texts.some((text) => !element.contains(text) && !page.isEvery(text, (line) => line.top < WINDOW.height || line.left >= box.right || line.right <= box.left));
  }
  return { bars, isUnsure };
}

/** How an element is turned in space, together with the boxes around it that share the same space. */
function spaceOf(element: Element, view: Window): DOMMatrix {
  const { transform, rotate, scale, translate } = view.getComputedStyle(element);
  const turn = rotate.split(" ");
  const parts = [
    /^\S+ \S+ \S/.test(translate) ? `translateZ(${translate.split(" ")[2]!})` : "",
    rotate === "none" ? "" : turn.length === 1 ? `rotate(${rotate})` : turn.length === 2 ? `rotate${turn[0]!.toUpperCase()}(${turn[1]!})` : `rotate3d(${turn.join(",")})`,
    scale === "none" ? "" : `scale3d(${[...scale.split(" "), ...(scale.includes(" ") ? [] : [scale]), "1"].slice(0, 3).join(",")})`,
    transform === "none" ? "" : transform,
  ];
  const own = new DOMMatrix(parts.join(" ").trim() || "none");
  const outer = element.parentElement;
  return outer && view.getComputedStyle(outer).transformStyle === "preserve-3d" ? spaceOf(outer, view).multiply(own) : own;
}

function showsBack(element: Element, view: Window): boolean {
  const m = spaceOf(element, view);
  const face = m.m11 * m.m22 - m.m12 * m.m21;
  const volume = m.m31 * (m.m12 * m.m23 - m.m13 * m.m22) - m.m32 * (m.m11 * m.m23 - m.m13 * m.m21) + m.m33 * face;
  return face * volume < 0;
}

/** For each animation: whether it changes more than how transparent something is. */
function touchedBy(doc: Document): ReadonlyMap<string, boolean> {
  const found = new Map<string, boolean>();
  for (const rule of rulesOf(doc)) {
    if (rule.constructor.name !== "CSSKeyframesRule") continue;
    const { name: animation, cssRules } = rule as CSSKeyframesRule;
    const names = [...cssRules].flatMap((step) => [...(step as CSSKeyframeRule).style]);
    found.set(animation, names.some((name) => !/^(?:opacity|visibility|animation-timing-function)$/.test(name)));
  }
  return found;
}

/**
 * Stops the animations of an element. One with an end stops where it is after half a minute, one without an end, or
 * that follows the scrolling, where the element shows best. Returns true if there is one of the second kind.
 */
function freeze(style: CSSStyleDeclaration, set: (values: Values) => void): boolean {
  const list = (value: string) => value.split(", ");
  const names = list(style.animationName);
  const pick = (value: string, index: number) => { const all = list(value); return all[index % all.length]!; };
  const timelines = (style as { animationTimeline?: string }).animationTimeline || "auto";
  const steps = names.map((_, index) => {
    const isFollowing = pick(timelines, index) !== "auto";
    const duration = isFollowing ? 1 : seconds(pick(style.animationDuration, index));
    return {
      duration,
      delay: isFollowing ? 0 : seconds(pick(style.animationDelay, index)),
      isEndless: isFollowing || pick(style.animationIterationCount, index) === "infinite" && duration > 0,
      isPaused: pick(style.animationPlayState, index) === "paused",
      isFollowing,
    };
  });
  const isEndless = steps.some((step) => step.isEndless);
  const show = (share: number) => set({
    "animation-delay": steps.map(({ delay, duration, isPaused, isFollowing }) => `${isPaused ? delay : isFollowing ? -share : delay - PATIENCE - (isEndless ? share * duration : 0)}s`).join(","),
    "animation-play-state": "paused",
    ...(steps.some((step) => step.isFollowing) ? { "animation-timeline": "auto", "animation-duration": steps.map(({ duration }) => `${duration}s`).join(",") } : {}),
  });
  if (steps.some((step) => step.isFollowing)) {
    // Only an animation that starts anew lets go of the scrolling.
    set({ "animation-name": "none" });
    void style.opacity;
    set({ "animation-name": names.join(","), "animation-range": "normal" });
  }
  show(0);
  if (!isEndless) return false;
  const rate = () => (style.visibility === "visible" ? Number(style.opacity) : 0);
  let best = { share: 0, value: rate() };
  for (let moment = 1; moment <= MOMENTS && best.value < 0.99; moment += 1) {
    show(moment / MOMENTS);
    if (rate() > best.value + 0.01) best = { share: moment / MOMENTS, value: rate() };
  }
  show(best.share);
  return true;
}

/** Values that make a box, with its padding and border, at least as large as this. */
function atLeast(page: Page, element: Element, side: "width" | "height", size: number): Values {
  const style = page.style(element);
  const edges = side === "height" ? ["top", "bottom"] : ["left", "right"];
  const frame = style.boxSizing === "border-box" ? 0 : edges.reduce((sum, edge) => sum + px(style.getPropertyValue(`padding-${edge}`)) + px(style.getPropertyValue(`border-${edge}-width`)), 0);
  return { [`max-${side}`]: "none", [`min-${side}`]: `${size - frame}px` };
}

/** Makes a box as high as its content, and the boxes around it higher by as much as they need for that. */
function heighten(page: Page, element: HTMLElement): void {
  const { bottom } = element.getBoundingClientRect();
  const around: { readonly box: HTMLElement; readonly gap: number }[] = [];
  let inner = element;
  while (page.style(inner).position !== "fixed" && inner.parentElement) {
    inner = inner.parentElement;
    around.push({ box: inner, gap: inner.getBoundingClientRect().bottom - bottom });
  }
  const { position, top } = page.style(element);
  // Held at its lower edge, it would grow out of the page.
  if (/absolute|fixed/.test(position)) page.pin(element, { top, bottom: "auto" });
  // Some content is as high as a part of its box, and grows with it once.
  for (let turn = 0; turn < 2 && element.scrollHeight > element.clientHeight + 1; turn += 1) page.pin(element, atLeast(page, element, "height", element.offsetHeight + element.scrollHeight - element.clientHeight));
  const end = element.getBoundingClientRect().bottom;
  for (const { box, gap } of around) {
    const now = box.getBoundingClientRect();
    if (now.bottom < end + gap - 1) page.pin(box, atLeast(page, box, "height", end + gap - now.top));
  }
}
