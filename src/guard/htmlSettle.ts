import { boxesIn, cutWords, heightOf, MAX_RIGHT, rulesOf, WINDOW } from "./htmlFrame";
import { overlapShare, type Box } from "./ink";
import { parseColor } from "./visibility";

/**
 * Brings an opened web page into the state in which a person can have read all of it: animations are over, boxes
 * one can scroll are as high as their content, and what stays in the window while scrolling is as high as the page.
 */

/** A person looks at a page for about this long, in milliseconds. */
const PATIENCE = 29_870;
/** How many moments of an animation without an end are compared. */
const MOMENTS = 12;
/** Texts can take turns. With less time than this in each round, in milliseconds, nobody can read one. */
const MIN_TIME = 1000;
/** The same for texts that follow the scrolling, as a part of the way. */
const MIN_SHARE = 0.25;
/** Changes that leave a text readable all the time. */
const GENTLE = /^(?:boxShadow|outline\w*|cursor|offset|computedOffset|easing|composite)$/;
/** More boxes to scroll than any CV has. */
const MAX_BOXES = 300;
export const FORM_VALUES = "textarea,select,datalist";
/** What covers this much of the window is there wherever one scrolls. */
const FULL = 0.95;
/** A box with one of these holds what is fixed in it, so that it moves with the page. */
const HOLDS_FIXED = /transform|translate|rotate|scale|perspective|filter|contain/;

/** A box that stays in the window while the page moves behind it, with all that sticks out of it. */
export interface Bar {
  readonly element: Element;
  readonly box: Box;
}

interface Restless {
  readonly box: Box;
  readonly element: Element | null;
}

export interface Settled {
  /** Words that no scrolling brings into the window, by their places in the text. */
  readonly lost: ReadonlyMap<Text, ReadonlySet<number>>;
  /** Lies in a part of a box that one has to scroll sideways to. In the picture other things can be there. */
  readonly isAside: (element: Element, left: number) => boolean;
  /** Empty if the page does not move. */
  readonly bars: readonly Bar[];
  /** Boxes that turn their back to the reader and are set not to show it. The picture would show it. */
  readonly backs: readonly HTMLElement[];
  /** Turned or bent so that the picture does not tell whether one can read it. */
  readonly isBent: (element: Element) => boolean;
  /** An animation without an end keeps changing this place, or its colours. */
  readonly keepsMoving: (element: Element) => boolean;
  /** Such an animation takes the text away at some moments, and brings it back at others. */
  readonly comesAndGoes: (element: Element) => boolean;
  /** It comes for a short time only. */
  readonly isRare: (element: Element) => boolean;
  /** Places where something moves. What it does to its own text is known. */
  readonly restless: readonly Restless[];
  /** Something may look different in a normal tab. */
  readonly isUnsure: boolean;
}

type Values = Readonly<Record<string, string>>;

const px = (value: string): number => Number.parseFloat(value) || 0;
/** A row of labels that one can push sideways may be as low as one line. */
const isNoticeable = ({ clientHeight, clientWidth }: Element, least = 40): boolean => clientHeight >= least && clientWidth >= 100;
/** A part such as `::before` is there only if a rule gives it a content. */
const isMade = ({ content }: CSSStyleDeclaration): boolean => !/^(?:none|normal)$/.test(content);
const isFull = ({ top, bottom }: Pick<Box, "top" | "bottom">): boolean => top <= WINDOW.height * (1 - FULL) && bottom >= WINDOW.height * FULL;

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
  readonly #sheet: CSSLayerBlockRule;
  readonly #range: Range;
  readonly #mark = `x-${Math.random().toString(36).slice(2)}`;
  #marks = 0;

  constructor(doc: Document, readonly view: Window) {
    const sheet = doc.createElement("style");
    // Of all rules marked as important, those in the first layer win. Bars for scrolling would make the page narrower than its picture.
    sheet.textContent = `@layer ${this.#mark}{*,*::before,*::after{transition:none!important;scrollbar-width:none!important}}`;
    doc.head.prepend(sheet);
    this.#sheet = sheet.sheet!.cssRules[0] as CSSLayerBlockRule;
    this.elements = [doc.documentElement, doc.body, ...doc.body.querySelectorAll<HTMLElement>("*")];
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
    this.#sheet.insertRule(`[${this.#mark}="${element.getAttribute(this.#mark)!}"]${part}{${Object.entries(values).map(([name, value]) => `${name}:${value}!important`).join(";")}}`, this.#sheet.cssRules.length);
  }

  linesOf(text: Text): Box[] {
    return boxesIn(this.#range, text);
  }

  /** Adds the words of which every part lies in such a place. */
  collect(found: Map<Text, Set<number>>, text: Text, isOut: (line: Box) => boolean): void {
    if (!this.linesOf(text).some(isOut)) return;
    const known = found.get(text) ?? new Set();
    for (const { index, 0: word } of cutWords(text.data)) {
      const boxes = boxesIn(this.#range, text, index, word.length);
      if (boxes.length > 0 && boxes.every(isOut)) known.add(index);
    }
    found.set(text, known);
  }

  /** Room one can scroll through, from top to bottom and from left to right. */
  scrollOf(element: Element): readonly [number, number] {
    const { overflowX, overflowY } = this.style(element);
    const canScroll = /auto|scroll/;
    return [canScroll.test(overflowY) ? element.scrollHeight - element.clientHeight : 0, canScroll.test(overflowX) ? element.scrollWidth - element.clientWidth : 0];
  }
}

export function settle(doc: Document, view: Window): Settled {
  const page = new Page(doc, view);
  const { isShutDown, isShutRight } = windowOf(doc, view);
  const { moving, restless } = stopAnimations(page, doc);
  const canMove = !isShutDown && heightOf(doc) > WINDOW.height + 1;
  const hasHighSticker = unstick(page, canMove);
  const pinned = pinnedIn(page, doc, canMove);
  const { below, aside } = findUnreachable(page, doc, pinned, isShutDown, isShutRight);
  const { tall, wide, cut, isUnsure: hasDoubtfulBox } = openBoxes(page, doc, pinned);
  const lost = new Map(cut);
  for (const [text, words] of [...aside, ...[...below].filter(([text]) => !tall.some((box) => box.contains(text)))]) lost.set(text, new Set([...lost.get(text) ?? [], ...words]));
  const height = heightOf(doc);
  const { bars, isUnsure } = canMove ? holdBars(page, pinned, height) : { bars: [], isUnsure: false };

  const turned = page.elements.filter((element) => {
    const { transform, rotate, scale, translate } = page.style(element);
    return /3d/.test(transform) || /[xy]|\d \d/.test(rotate) || /^\S+ \S+ \S/.test(scale) || /^\S+ \S+ \S/.test(translate);
  });
  const inSpace = turned.map((element) => element.parentElement).filter((outer, index): outer is HTMLElement => outer !== null && sharesSpace(outer, view) && Math.abs(spaceOf(turned[index]!, view).m43) > 0.01);
  const flips = turned.length === 0 ? [] : page.elements.filter((element) => page.style(element).backfaceVisibility === "hidden");
  const backs = flips.filter((element) => showsBack(element, view));
  const bent = [
    ...inSpace,
    // Seen from the side, a box can show its back earlier.
    ...flips.filter((element) => Math.abs(spaceOf(element, view).m13) > 0.01 || Math.abs(spaceOf(element, view).m23) > 0.01),
    ...page.elements.filter((element) => page.style(element).transform !== "none" && isSlanted(element, view)),
  ];
  return {
    lost, bars, backs, restless,
    isUnsure: isUnsure || hasHighSticker || hasDoubtfulBox
      // Here everything is at its goal at once. A slow change could keep a text out of sight for hours.
      || rulesOf(doc).some((rule) => rule.constructor.name === "CSSStartingStyleRule"),
    isAside: (element, left) => wide.some(({ box, right }) => left >= right - 1 && box.contains(element)),
    isBent: (element) => bent.some((box) => box.contains(element)),
    keepsMoving: (element) => [...moving.keys()].some((box) => box.contains(element)),
    comesAndGoes: (element) => [...moving].some(([box, { share }]) => share > 0 && share < 1 && box.contains(element)),
    isRare: (element) => [...moving].some(([box, { isRare }]) => isRare && box.contains(element)),
  };
}

interface Turn {
  /** Part of the time in which it can be seen. */
  readonly share: number;
  readonly isRare: boolean;
}

/** A person could see it at this moment, as far as its own settings tell. */
function isThere(page: Page, element: Element): boolean {
  const { opacity, visibility } = page.style(element);
  const { left, right, width, height } = element.getBoundingClientRect();
  return Number(opacity) >= 0.3 && visibility === "visible" && right > 0 && left < WINDOW.width && width > 1 && height > 1;
}

/**
 * Stops every animation where it is after half a minute. Returns the elements that never come to rest, each with the
 * share of time in which it can be seen, and the places they pass on their way.
 */
function stopAnimations(page: Page, doc: Document): { readonly moving: ReadonlyMap<Element, Turn>; readonly restless: Restless[] } {
  const moving = new Map<Element, Turn>();
  const restless: Restless[] = [];
  for (const drawing of doc.querySelectorAll("svg")) {
    if (drawing.ownerSVGElement || !drawing.querySelector("animate,animateTransform,animateMotion,set")) continue;
    drawing.pauseAnimations();
    drawing.setCurrentTime(PATIENCE / 1000);
    restless.push({ box: drawing.getBoundingClientRect(), element: null });
  }
  const endless: { readonly target: Element; readonly part: string | null; readonly show: (share: number) => void; readonly room: number; readonly round: number }[] = [];
  for (const animation of doc.getAnimations()) {
    const effect = animation.effect as KeyframeEffect | null;
    const target = effect?.target;
    if (!effect || !target) continue;
    const { timeline } = animation as { readonly timeline: { readonly source?: Element | null } | null };
    const isFollowing = timeline !== doc.timeline;
    let room = 0;
    if (isFollowing) {
      const scroller = timeline?.source;
      const isWindow = scroller === doc.scrollingElement;
      const way = !scroller ? 0 : isWindow ? heightOf(doc) - WINDOW.height : Math.max(...page.scrollOf(scroller));
      if (isWindow && timeline?.constructor.name === "ScrollTimeline") room = way;
      if (way <= 1) {
        // It follows something that does not move.
        animation.cancel();
        continue;
      }
    } else if (animation.playState === "paused") continue;
    animation.pause();
    const { endTime, duration } = effect.getComputedTiming();
    const isEndless = isFollowing || endTime === Infinity;
    /** `share` is the part of a round before the moment at which it stays. */
    const show = (share: number) => {
      animation.currentTime = isFollowing ? (globalThis as unknown as { CSS: { percent(value: number): CSSNumberish } }).CSS.percent(100 - share * 100)
        : isEndless ? Math.max(0, PATIENCE - share * Number(duration)) : Math.min(PATIENCE, Number(endTime));
    };
    show(0);
    const isGentle = effect.getKeyframes().every((step) => Object.entries(step).every(([name, value]) => GENTLE.test(name) || name === "opacity" && Number(value) >= 0.5));
    if (isEndless && !isGentle) endless.push({ target, part: effect.pseudoElement, show, room, round: isFollowing ? MIN_TIME / MIN_SHARE : Number(duration) });
  }
  for (const { target, part, show, room, round } of endless) {
    let seen = 0;
    let all = 0;
    for (let moment = 0; moment < MOMENTS; moment += 1) {
      show(moment / MOMENTS);
      const box = target.getBoundingClientRect();
      // Where it follows the window, only the moments count in which its place is in the window.
      const top = room * (1 - moment / MOMENTS);
      if (room === 0 || box.bottom > top && box.top < top + WINDOW.height) {
        all += 1;
        if (part || isThere(page, target)) seen += 1;
      }
      if (box.width > 0 && box.height > 0) restless.push({ box, element: target });
    }
    const share = all === 0 ? 0 : seen / all;
    const other = moving.get(target);
    moving.set(target, { share: Math.min(share, other?.share ?? 1), isRare: share < 1 && share * round < MIN_TIME || other?.isRare === true });
    show(0);
  }
  return { moving, restless };
}

/** Puts what sticks to an edge of the window in its own place. Returns true if something could cover what follows. */
function unstick(page: Page, canMove: boolean): boolean {
  let isUnsure = false;
  for (const element of page.elements) {
    const { contentVisibility, position, marginBottom } = page.style(element);
    if (contentVisibility === "auto") page.pin(element, { "content-visibility": "visible" });
    if (position !== "sticky") continue;
    let scroller = element.parentElement;
    while (scroller && !/auto|scroll|hidden/.test(page.style(scroller).overflow)) scroller = scroller.parentElement;
    const isMoving = scroller ? Math.max(...page.scrollOf(scroller)) > 1 : canMove;
    const before = element.getBoundingClientRect();
    page.pin(element, { position: "relative", inset: "auto" });
    if (!isMoving && !canMove) {
      // It stays where it is for good.
      const after = element.getBoundingClientRect();
      page.pin(element, { inset: `${before.top - after.top}px auto auto ${before.left - after.left}px` });
      continue;
    }
    const high = Math.min(WINDOW.height, scroller?.clientHeight ?? WINDOW.height) / 2;
    isUnsure ||= element.offsetHeight >= Math.min(200, high) && px(marginBottom) < -20
      || element.offsetHeight >= high && page.texts.some((text) => element.parentElement!.contains(text) && element.compareDocumentPosition(text) === Node.DOCUMENT_POSITION_FOLLOWING
        && page.linesOf(text).some(({ left, right }) => left < before.right && right > before.left));
  }
  return isUnsure;
}

/** Boxes that stay in the window. In some boxes, a fixed one moves along with the page. */
function pinnedIn(page: Page, doc: Document, canMove: boolean): HTMLElement[] {
  const fixed = page.elements.filter((element) => page.style(element).position === "fixed");
  if (!canMove || fixed.length === 0) return fixed;
  const tops = fixed.map((element) => element.getBoundingClientRect().top);
  page.view.scrollTo({ top: 100, behavior: "instant" });
  const moved = page.view.scrollY;
  const pinned = fixed.filter((element, index) => moved < 1 || Math.abs(element.getBoundingClientRect().top - tops[index]!) < 1);
  page.view.scrollTo({ top: 0, behavior: "instant" });
  return pinned;
}

type Words = Map<Text, Set<number>>;

/** Words beyond an edge of the window over which one cannot scroll. */
function findUnreachable(page: Page, doc: Document, pinned: readonly Element[], isShutDown: boolean, isShutRight: boolean): { readonly below: Words; readonly aside: Words } {
  const isPinned = (text: Text) => pinned.some((box) => box.contains(text));
  const end = Math.max(WINDOW.height, heightOf(doc));
  const below: Words = new Map();
  const aside: Words = new Map();
  for (const text of page.texts) {
    const isHeld = isPinned(text);
    page.collect(below, text, ({ top }) => top >= (isShutDown || isHeld ? WINDOW.height : end));
    if (isShutRight || isHeld) page.collect(aside, text, ({ left }) => left >= WINDOW.width);
  }
  if (aside.size === 0) return { below, aside };
  // It may show in a larger window.
  const frame = page.view.frameElement as HTMLElement;
  frame.style.width = `${MAX_RIGHT}px`;
  const still: Words = new Map();
  for (const text of aside.keys()) page.collect(still, text, ({ left }) => left >= MAX_RIGHT);
  frame.style.width = `${WINDOW.width}px`;
  return { below, aside: still };
}

interface Opened {
  readonly tall: readonly HTMLElement[];
  readonly wide: readonly { readonly box: HTMLElement; readonly right: number }[];
  /** Words beside these boxes that stay cut off. */
  readonly cut: Words;
  /** There were too many, or something may keep a person from scrolling in one of them. */
  readonly isUnsure: boolean;
}

/** True if a layer covers most of a box, so that nobody can scroll in it or see what comes up there. */
function liesOver(page: Page, doc: Document, layer: HTMLElement, element: Element): boolean {
  if (overlapShare(element.getBoundingClientRect(), layer.getBoundingClientRect()) < 0.5) return false;
  const { pointerEvents, backgroundColor, backgroundImage } = page.style(layer);
  if (pointerEvents === "none" && backgroundImage === "none" && parseColor(backgroundColor)[3] < 0.1) return false;
  page.view.scrollTo({ top: element.getBoundingClientRect().top + page.view.scrollY, behavior: "instant" });
  page.pin(layer, { "pointer-events": "auto" });
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const stack = doc.elementsFromPoint((left + right) / 2, Math.min(WINDOW.height - 1, (top + bottom) / 2));
  page.view.scrollTo({ top: 0, behavior: "instant" });
  page.pin(layer, { "pointer-events": pointerEvents });
  return stack.includes(layer) && !stack.slice(0, stack.indexOf(layer)).some((part) => element.contains(part));
}

/** Gives every box one can scroll the size of its content. */
function openBoxes(page: Page, doc: Document, pinned: readonly Element[]): Opened {
  const { isShutDown, owner } = windowOf(doc, page.view);
  const wide: { readonly box: HTMLElement; readonly right: number }[] = [];
  const tall: HTMLElement[] = [];
  const cut: Words = new Map();
  let isUnsure = false;
  const layers = page.elements.filter((element) => {
    const { position, zIndex, visibility } = page.style(element);
    return /absolute|fixed|sticky/.test(position) && !zIndex.startsWith("-") && visibility === "visible";
  });
  for (const element of page.elements.slice(1)) {
    if (element === owner) continue;
    const [down, across] = page.scrollOf(element);
    const [isTall, isWide] = [down > 1, across > 1];
    const least = isTall ? 40 : 14;
    if (!isTall && !isWide || !isNoticeable(element, least) || element.matches(FORM_VALUES)) continue;
    // The boxes around it must show it, too, and so must the window if it does not move.
    const box = element.getBoundingClientRect();
    const frames: HTMLElement[] = [];
    for (let outer = element.parentElement; outer; outer = outer.parentElement) if (/hidden|clip/.test(page.style(outer).overflow)) frames.push(outer);
    if (!frames.every((outer) => isNoticeable(outer, least) && overlapShare(box, outer.getBoundingClientRect()) >= 0.5)) continue;
    const isHeld = (isShutDown || pinned.some((bar) => bar.contains(element))) && !tall.some((outer) => outer.contains(element));
    if (isHeld && overlapShare(box, { left: 0, top: 0, right: WINDOW.width, bottom: WINDOW.height }) < 0.5) continue;
    if (tall.length + wide.length >= MAX_BOXES) return { tall, wide, cut, isUnsure: true };
    isUnsure ||= page.style(element).pointerEvents === "none" || layers.some((layer) => !layer.contains(element) && !element.contains(layer) && liesOver(page, doc, layer, element));

    const edges = frames.map((outer) => outer.getBoundingClientRect());
    // Making room for this box must not bring up what is cut off beside it.
    for (const [index, outer] of frames.entries()) {
      const { left, right, top, bottom } = edges[index]!;
      const { overflowX, overflowY } = page.style(outer);
      const [isShutX, isShutY] = [overflowX, overflowY].map((value) => /hidden|clip/.test(value));
      const isIn = (text: Text) => {
        for (let inner = text.parentElement; inner && inner !== outer; inner = inner.parentElement) if (inner === element || Math.max(...page.scrollOf(inner)) > 1) return false;
        return outer.contains(text);
      };
      for (const text of page.texts) if (isIn(text)) page.collect(cut, text, (line) => isShutX! && (line.left >= right || line.right <= left) || isShutY! && (line.top >= bottom || line.bottom <= top));
    }
    if (isTall) {
      tall.push(element);
      heighten(page, element);
    }
    if (!isWide) continue;
    wide.push({ box: element, right: Math.min(box.right, ...edges.map(({ right }) => right)) });
    for (const outer of frames) page.pin(outer, { "overflow-x": "visible", "overflow-y": "clip" });
    page.pin(element, { overflow: "visible", ...atLeast(page, element, "width", element.offsetWidth + element.scrollWidth - element.clientWidth) });
  }
  return { tall, wide, cut, isUnsure };
}

/** The room a box takes up with everything in it, its shadow and its outline. */
function extentOf(page: Page, element: Element): Box | null {
  const boxes = [element, ...element.querySelectorAll("*")].flatMap((part): Box[] => {
    const { left, top, right, bottom, width, height } = part.getBoundingClientRect();
    const { boxShadow, outlineStyle, outlineWidth, outlineOffset, visibility } = page.style(part);
    if (visibility !== "visible") return [];
    const shadow = boxShadow === "none" || boxShadow.includes("inset") ? 0 : (boxShadow.replace(/\([^)]*\)/g, "").match(/-?[\d.]+px/g) ?? []).reduce((sum, value) => sum + Math.abs(px(value)), 0);
    const edge = Math.max(shadow, outlineStyle === "none" ? 0 : px(outlineWidth) + px(outlineOffset));
    return edge > 20 || width > 0 && height > 0 ? [{ left: left - edge, top: top - edge, right: right + edge, bottom: bottom + edge }] : [];
  });
  if (boxes.length === 0) return null;
  const pick = (side: keyof Box, choose: (...values: number[]) => number) => boxes.reduce((most, box) => choose(most, box[side]), boxes[0]![side]);
  return { left: pick("left", Math.min), top: pick("top", Math.min), right: pick("right", Math.max), bottom: pick("bottom", Math.max) };
}

/**
 * Makes what fills the window as high as the page, because it is there at every place of the page. Returns the
 * smaller boxes, and whether something may go on covering the page.
 */
function holdBars(page: Page, pinned: readonly HTMLElement[], height: number): { readonly bars: Bar[]; readonly isUnsure: boolean } {
  let isUnsure = false;
  for (const element of page.elements) {
    for (const part of ["::before", "::after"]) {
      const style = page.style(element, part);
      if (style.position !== "fixed" || !isMade(style)) continue;
      let isHeld = false;
      for (let outer: Element | null = element; outer && !isHeld; outer = outer.parentElement) isHeld = holdsFixed(page.style(outer));
      if (isHeld) continue;
      const [top, size] = [px(style.top), px(style.height)];
      if (isFull({ top, bottom: top + size })) page.pin(element, { bottom: "auto", "min-height": `${height}px`, "max-height": "none" }, part);
      else isUnsure ||= size >= WINDOW.height / 2 || style.boxShadow !== "none" && !style.boxShadow.includes("inset");
    }
  }
  const bars: Bar[] = [];
  for (const element of pinned) {
    const box = extentOf(page, element);
    if (!box || bars.some((bar) => bar.element.contains(element))) continue;
    if (!isFull(box)) {
      bars.push({ element, box });
      continue;
    }
    const layers = [element, ...element.querySelectorAll<HTMLElement>("*")].filter((part) => isFull(part.getBoundingClientRect()));
    if (/\S/.test(element.textContent!) || layers.length === 0) {
      isUnsure ||= layers.length === 0 || page.texts.some((text) => !element.contains(text) && page.linesOf(text).some((line) => line.top >= WINDOW.height && line.left < box.right && line.right > box.left));
      continue;
    }
    page.pin(element, { top: page.style(element).top, bottom: "auto" });
    for (const layer of layers) if (layer.getBoundingClientRect().height < height) page.pin(layer, atLeast(page, layer, "height", height));
  }
  return { bars, isUnsure };
}

function holdsFixed(style: CSSStyleDeclaration): boolean {
  const { transform, translate, rotate, scale, perspective, filter, backdropFilter, contain, willChange } = style;
  return [transform, translate, rotate, scale, perspective, filter, backdropFilter].some((value) => value && value !== "none")
    || /paint|layout|strict|content/.test(contain) || HOLDS_FIXED.test(willChange);
}

/** What is in it is turned in one space with it. Several other settings make a box flat again. */
function sharesSpace(element: Element, view: Window): boolean {
  const { transformStyle, overflowX, overflowY, opacity, filter, clip, clipPath, isolation, maskImage, mixBlendMode, contain, willChange } = view.getComputedStyle(element);
  return transformStyle === "preserve-3d" && overflowX === "visible" && overflowY === "visible" && Number(opacity) === 1 && clip === "auto" && isolation === "auto"
    && mixBlendMode === "normal" && [filter, clipPath, maskImage].every((value) => !value || value === "none") && !/paint|strict|content/.test(contain) && !/opacity|filter|mask|clip/.test(willChange);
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
  return outer && sharesSpace(outer, view) ? spaceOf(outer, view).multiply(own) : own;
}

/** True if letters in it lean so far that they turn into lines. */
function isSlanted(element: Element, view: Window): boolean {
  let all = new DOMMatrix();
  for (let outer: Element | null = element; outer; outer = outer.parentElement) {
    const { transform } = view.getComputedStyle(outer);
    if (transform !== "none") all = new DOMMatrix(transform).multiply(all);
  }
  return Math.abs(all.a * all.d - all.b * all.c) < 0.35 * Math.hypot(all.a, all.b) * Math.hypot(all.c, all.d);
}

function showsBack(element: Element, view: Window): boolean {
  const m = spaceOf(element, view);
  const face = m.m11 * m.m22 - m.m12 * m.m21;
  const volume = m.m31 * (m.m12 * m.m23 - m.m13 * m.m22) - m.m32 * (m.m11 * m.m23 - m.m13 * m.m21) + m.m33 * face;
  return face * volume < 0;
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
