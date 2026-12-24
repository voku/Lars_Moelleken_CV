import { Behind, isEmptyPane } from "./htmlBehind";
import { heightOf, MAX_RIGHT, WINDOW } from "./htmlFrame";
import { stopAnimations, type Restless } from "./htmlMotion";
import { atLeast, extentOf, holdsFixed, isSolid, Page, partBox, PARTS, px, windowOf, type Words } from "./htmlPage";
import { inner, rulesOf, selectorsOf } from "./htmlSelectors";
import { isSlanted, sharesSpace, showsBack, spaceOf } from "./htmlSpace";
import { overlapShare, type Box } from "./ink";
import { parseColor } from "./visibility";

/**
 * Brings an opened web page into the state in which a person can have read all of it: animations are over, boxes
 * one can scroll are as high as their content, and what stays in the window while scrolling is as high as the page.
 */

/** More boxes to scroll than any CV has. */
const MAX_BOXES = 300;
export const FORM_VALUES = "textarea,select,datalist";
/** What covers this much of the window is there wherever one scrolls. */
const FULL = 0.95;
/** A page that moves by less than this does not really move. */
const MIN_WAY = 40;
/** Who opens a page waits this long for something to appear, in seconds. */
const MAX_START = 5;
/** This part of a line, above and below its middle, has to be free to read it. */
const CORE = 0.3;

/** A box that stays in the window while the page moves behind it, with all that sticks out of it. */
export interface Bar {
  readonly element: Element;
  readonly box: Box;
}

export interface Settled {
  /** Words that no scrolling brings into the window, by their places in the text. */
  readonly lost: ReadonlyMap<Text, ReadonlySet<number>>;
  /** Lies in a part of a box that one has to scroll sideways to. In the picture other things can be there. */
  readonly isAside: (element: Element, line: Box) => boolean;
  /** How far the page reaches to both sides on a large screen, and `end`, how far one can scroll it at most. */
  readonly reach: { readonly left: number; readonly right: number; readonly end: number };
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
  /** It comes for a short time only, or looks different at other times. */
  readonly isRare: (element: Element) => boolean;
  /** Places where something moves. */
  readonly restless: readonly Restless[];
  /** Something may look different in a normal tab. */
  readonly isUnsure: boolean;
}

/** A row of labels that one can push sideways may be as low as one line. */
const isNoticeable = ({ clientHeight, clientWidth }: Element, least = 40): boolean => clientHeight >= least && clientWidth >= 100;
const isFull = ({ top, bottom }: Pick<Box, "top" | "bottom">): boolean => top <= WINDOW.height * (1 - FULL) && bottom >= WINDOW.height * FULL;
const middle = (from: number, to: number): number => (from + to) / 2;
/** Cut off by more than half, a line cannot be read. */
const isBelow = (edge: number) => ({ top, bottom }: Box): boolean => middle(top, bottom) >= edge;
const isRightOf = (edge: number) => ({ left, right }: Box): boolean => middle(left, right) >= edge;
const isOutside = (area: Box) => (line: Box): boolean => isBelow(area.bottom)(line) || !isBelow(area.top)(line) || isRightOf(area.right)(line) || !isRightOf(area.left)(line);
const meet = (one: Box, other: Box): Box =>
  ({ left: Math.max(one.left, other.left), top: Math.max(one.top, other.top), right: Math.min(one.right, other.right), bottom: Math.min(one.bottom, other.bottom) });
const isEmpty = ({ left, top, right, bottom }: Box): boolean => right - left <= 1 || bottom - top <= 1;
const isAcross = (line: Box, other: Box): boolean => Math.min(line.right, other.right) - Math.max(line.left, other.left) > (line.right - line.left) * 0.5;

/**
 * True if boxes that stand still are in front of a line wherever one scrolls. The line moves up by `from` to `to`.
 * Without `area`, that is all there is to it. With it, the line also has to be inside.
 */
export function isTrapped(line: Box, covers: readonly Box[], from: number, to: number, area?: Box): boolean {
  const half = (line.bottom - line.top) * CORE;
  const place = middle(line.top, line.bottom);
  const blocks = covers.filter((cover) => isAcross(line, cover)).map(({ top, bottom }) => [place - half - bottom, place + half - top] as const);
  const [first, last] = area ? [Math.max(from, place + half - area.bottom), Math.min(to, place - half - area.top)] : [from, to];
  return first > last || [first, last, ...blocks.flat()].every((way) => way < first || way > last || blocks.some(([start, end]) => way > start && way < end));
}

export function settle(doc: Document, view: Window): Settled {
  // From here on, everything is at its goal at once. A slow change could keep a text out of sight for hours.
  const hasSlowStart = rulesOf(doc).some((rule) => rule.constructor.name === "CSSStartingStyleRule" && startsSlowly(rule as CSSGroupingRule, doc, view));
  const page = new Page(doc, view);
  const { isShutDown, isShutRight } = windowOf(doc, view);
  const { moving, restless, isUnsure: isMuch } = stopAnimations(page);
  const way = isShutDown ? 0 : heightOf(doc) - WINDOW.height;
  const canMove = way > 1;
  const [back, on] = rangeOf(doc.scrollingElement ?? doc.documentElement, "left", true);
  const hasHighSticker = unstick(page, way);
  const pinned = pinnedIn(page, canMove);
  const { below, aside } = findUnreachable(page, pinned, isShutDown, isShutRight);
  const { tall, wide, cut, isUnsure: hasDoubtfulBox } = openBoxes(page, pinned);
  const lost = new Map(cut);
  for (const [text, words] of [...aside, ...[...below].filter(([text]) => !tall.some((box) => box.contains(text)))]) lost.set(text, new Set([...lost.get(text) ?? [], ...words]));
  const { bars, isUnsure } = canMove ? holdBars(page, pinned, heightOf(doc)) : { bars: [], isUnsure: false };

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
    isUnsure: isUnsure || isMuch || hasHighSticker || hasDoubtfulBox || hasSlowStart,
    isAside: (element, line) => wide.some(({ box, left, right }) => (line.left >= right - 1 || line.right <= left + 1) && box.contains(element)),
    // Pages in Hebrew or Arabic go on to the left.
    reach: isShutRight ? { left: 0, right: MAX_RIGHT, end: 0 } : { left: Math.max(back, WINDOW.width - MAX_RIGHT), right: back < 0 ? WINDOW.width : MAX_RIGHT, end: WINDOW.width + on },
    isBent: (element) => bent.some((box) => box.contains(element)),
    keepsMoving: (element) => [...moving.keys()].some((box) => box.contains(element)),
    comesAndGoes: (element) => [...moving].some(([box, { share }]) => share > 0 && share < 1 && box.contains(element)),
    isRare: (element) => [...moving].some(([box, { isRare }]) => isRare && box.contains(element)),
  };
}

/** True if something on the page could take its time to get from the look of the first moment to that of the others. A closed menu is not on the page. */
function startsSlowly(rule: CSSGroupingRule, doc: Document, view: Window): boolean {
  let outer = rule.parentRule;
  while (outer && !("selectorText" in outer)) {
    // Its selectors mean something else than elsewhere.
    if (outer.constructor.name === "CSSScopeRule") return true;
    outer = outer.parentRule;
  }
  const selectors = selectorsOf([...outer ? [outer] : [], ...inner(rule.cssRules)]);
  const most = (times: string) => Math.max(...times.split(",").map((time) => px(time)));
  return selectors.length === 0 || selectors.some((selector) => {
    if (/&|:scope/.test(selector)) return true;
    const [part = null] = /::[\w-]+(?:\([^)]*\))?/.exec(selector) ?? [];
    try {
      return [...doc.querySelectorAll(selector.replace(/::[\w-]+(?:\([^)]*\))?/g, ""))].some((element) => {
        const { transitionDuration, transitionDelay } = view.getComputedStyle(element, part);
        return most(transitionDuration) + most(transitionDelay) > MAX_START;
      });
    } catch {
      return true;
    }
  });
}

/** Something that sticks to an edge of what one scrolls. */
interface Sticker {
  readonly element: HTMLElement;
  readonly box: Box;
  readonly scroller: Element | null;
  /** It sticks as long as this is in sight. */
  readonly holder: Element;
  readonly from: number;
  readonly to: number;
}

/** Puts what sticks to an edge of the window in its own place. Returns true if something could cover what follows. */
function unstick(page: Page, way: number): boolean {
  let isUnsure = false;
  const stickers: Sticker[] = [];
  for (const element of page.elements) {
    const { contentVisibility, contain, position, marginBottom, display, top, bottom } = page.style(element);
    // Without the waiting, it still cuts off what sticks out, and its layers stay among themselves.
    if (contentVisibility === "auto") page.pin(element, { "content-visibility": "visible", contain: /size|strict/.test(contain) ? contain.includes("inline") ? "inline-size layout paint style" : "strict" : "content" });
    if (position !== "sticky") continue;
    let scroller = element.parentElement;
    while (scroller && !/auto|scroll|hidden/.test(page.style(scroller).overflow)) scroller = scroller.parentElement;
    const room = scroller ? Math.max(...page.scrollOf(scroller)) : way;
    const box = element.getBoundingClientRect();
    page.pin(element, { position: "relative", inset: "auto", isolation: "isolate" });
    if (room < Math.max(2, Math.min(MIN_WAY, element.offsetHeight / 2))) {
      // It stays where it is for good.
      const after = element.getBoundingClientRect();
      page.pin(element, { inset: `${box.top - after.top}px auto auto ${box.left - after.left}px` });
      continue;
    }
    const high = scroller?.clientHeight ?? WINDOW.height;
    isUnsure ||= element.offsetHeight >= Math.min(200, high / 2) && px(marginBottom) < -20;
    const from = top !== "auto" ? px(top) : high - px(bottom) - element.offsetHeight;
    stickers.push({ element, box, scroller, holder: display.startsWith("table") && element.closest("table") || element.parentElement!, from: Math.max(0, from), to: Math.min(high, from + element.offsetHeight) });
  }
  return isUnsure || stickers.some(({ element, box, scroller, holder }) => {
    const all = stickers.filter((other) => other.scroller === scroller && other.holder === holder && isAcross(box, other.box)).sort((a, b) => a.from - b.from);
    let [covered, end] = [0, 0];
    for (const { from, to } of all) {
      covered += Math.max(0, to - Math.max(from, end));
      end = Math.max(end, to);
    }
    return covered >= (scroller?.clientHeight ?? WINDOW.height) / 2 && page.texts.some((text) => holder.contains(text) && element.compareDocumentPosition(text) === Node.DOCUMENT_POSITION_FOLLOWING
      && !all.some((other) => other.element.contains(text)) && page.linesOf(text).some(({ left, right }) => left < box.right && right > box.left));
  });
}

/** Boxes that stay in the window. In some boxes, a fixed one moves along with the page. */
function pinnedIn(page: Page, canMove: boolean): HTMLElement[] {
  const fixed = page.elements.filter((element) => page.style(element).position === "fixed");
  if (!canMove || fixed.length === 0) return fixed;
  const tops = fixed.map((element) => element.getBoundingClientRect().top);
  page.view.scrollTo({ top: 100, behavior: "instant" });
  const moved = page.view.scrollY;
  const pinned = fixed.filter((element, index) => moved < 1 || Math.abs(element.getBoundingClientRect().top - tops[index]!) < 1);
  page.view.scrollTo({ top: 0, behavior: "instant" });
  return pinned;
}

/** Words beyond an edge of the window over which one cannot scroll. */
function findUnreachable(page: Page, pinned: readonly Element[], isShutDown: boolean, isShutRight: boolean): { readonly below: Words; readonly aside: Words } {
  const isPinned = (text: Text) => pinned.some((box) => box.contains(text));
  const end = Math.max(WINDOW.height, heightOf(page.doc));
  const below: Words = new Map();
  const aside: Words = new Map();
  for (const text of page.texts) {
    const isHeld = isPinned(text);
    page.collect(below, text, isBelow(isShutDown || isHeld ? WINDOW.height : end));
    if (isShutRight || isHeld) page.collect(aside, text, isRightOf(WINDOW.width));
  }
  if (aside.size === 0) return { below, aside };
  // It may show in a larger window.
  const frame = page.view.frameElement as HTMLElement;
  frame.style.width = `${MAX_RIGHT}px`;
  const still: Words = new Map();
  for (const [text, words] of aside) {
    const shown: Words = new Map();
    page.collect(shown, text, (line) => !isRightOf(MAX_RIGHT)(line));
    still.set(text, new Set([...words].filter((start) => !shown.get(text)?.has(start))));
  }
  frame.style.width = `${WINDOW.width}px`;
  return { below, aside: still };
}

interface Opened {
  readonly tall: readonly HTMLElement[];
  readonly wide: readonly { readonly box: HTMLElement; readonly left: number; readonly right: number }[];
  /** Words in and beside these boxes that no scrolling shows. */
  readonly cut: Words;
  /** There were too many, or something may keep a person from scrolling in one of them, or from seeing what comes up. */
  readonly isUnsure: boolean;
}

/** Whether a layer lies in front of a box in this area of the window. */
function liesOver(page: Page, layer: HTMLElement, element: Element, area: Box): boolean {
  const { pointerEvents } = page.style(layer);
  const before = page.view.scrollY;
  page.view.scrollTo({ top: area.top + before, behavior: "instant" });
  page.pin(layer, { "pointer-events": "auto" });
  const moved = page.view.scrollY - before;
  const stack = page.doc.elementsFromPoint(middle(area.left, area.right), Math.min(WINDOW.height - 1, middle(area.top, area.bottom) - moved));
  page.view.scrollTo({ top: before, behavior: "instant" });
  page.pin(layer, { "pointer-events": pointerEvents });
  return stack.includes(layer) && !stack.slice(0, stack.indexOf(layer)).some((part) => element.contains(part));
}

/** Large enough to keep a person from scrolling in the box, even if one can look through it. */
function keepsOut(page: Page, layer: HTMLElement, element: Element): boolean {
  const box = element.getBoundingClientRect();
  if (overlapShare(box, layer.getBoundingClientRect()) < 0.5) return false;
  const { pointerEvents, backgroundColor, backgroundImage } = page.style(layer);
  return !(pointerEvents === "none" && backgroundImage === "none" && parseColor(backgroundColor)[3] < 0.1) && liesOver(page, layer, element, box);
}

/** How far the content of a box moves up or to the left at most, and how far the other way. */
function rangeOf(element: Element, side: "top" | "left", canScroll: boolean): readonly [number, number] {
  if (!canScroll) return [0, 0];
  const name = side === "top" ? "scrollTop" : "scrollLeft";
  const now = element[name];
  const goTo = (place: number) => {
    element.scrollTo({ [side]: place, behavior: "instant" });
    return element[name] - now;
  };
  const range = [goTo(-1e7), goTo(1e7)] as const;
  goTo(now);
  return range;
}

/** Texts that move along with a box if one scrolls in it, but not those in another box to scroll. */
function textsMovedBy(page: Page, element: Element): Text[] {
  const isHolder = page.style(element).position !== "static" || holdsFixed(element, page.view);
  const known = new Map<Element, boolean>([[element, true]]);
  const isMoved = (inner: Element, isLoose: boolean): boolean => {
    if (inner === element) return !isLoose || isHolder;
    if (!isLoose && known.has(inner)) return known.get(inner)!;
    const { position } = page.style(inner);
    const isOut = position === "fixed" || Math.max(...page.scrollOf(inner)) > 1 || inner.matches(FORM_VALUES);
    const result = !isOut && isMoved(inner.parentElement!, position === "absolute" || isLoose && position === "static" && !holdsFixed(inner, page.view));
    if (!isLoose) known.set(inner, result);
    return result;
  };
  return page.texts.filter((text) => element.contains(text) && isMoved(text.parentElement!, false));
}

/** Gives every box one can scroll the size of its content. */
function openBoxes(page: Page, pinned: readonly Element[]): Opened {
  const { isShutDown, owner } = windowOf(page.doc, page.view);
  const wide: { readonly box: HTMLElement; readonly left: number; readonly right: number }[] = [];
  const tall: HTMLElement[] = [];
  const cut: Words = new Map();
  let isUnsure = false;
  const layers = page.elements.filter((element) => {
    const { position, zIndex, visibility } = page.style(element);
    return /absolute|fixed|sticky/.test(position) && !zIndex.startsWith("-") && visibility === "visible";
  });
  // Rules can ask for the height of a box, which is about to change.
  // Two of them side by side are as high as each other. Each of them has to stay one to scroll until it is its turn.
  for (const [element, height] of page.elements.slice(1).filter((part) => part !== owner && page.scrollOf(part)[0] > 1 && !part.matches(FORM_VALUES)).map((part) => [part, page.style(part).height] as const)) if (height.endsWith("px")) page.pin(element, { "max-height": height });
  const asksForHeight = rulesOf(page.doc).some((rule) => rule.constructor.name === "CSSContainerRule" && /height|block-size|ratio|orientation|scroll-state/.test((rule as CSSContainerRule).conditionText));
  for (const element of page.elements.slice(1)) {
    if (element === owner) continue;
    const [down, across] = page.scrollOf(element);
    const [isTall, isWide] = [down > 1, across > 1];
    const least = isTall ? 40 : 14;
    if (!isTall && !isWide || !isNoticeable(element, least) || element.matches(FORM_VALUES)) continue;
    // The boxes around it must show it, too, and so must the window if it does not move.
    const box = element.getBoundingClientRect();
    const frames: HTMLElement[] = [];
    for (let outer = element.parentElement; outer; outer = outer.parentElement) {
      const { overflow, contain, clipPath } = page.style(outer);
      if (/hidden|clip/.test(overflow) || /paint|strict|content/.test(contain)) frames.push(outer);
      isUnsure ||= isTall && clipPath !== "none";
    }
    if (!frames.every((outer) => isNoticeable(outer, least) && overlapShare(box, outer.getBoundingClientRect()) >= 0.5)) continue;
    const isHeld = (isShutDown || pinned.some((bar) => bar.contains(element))) && !tall.some((outer) => outer.contains(element));
    const area = { left: 0, top: 0, right: WINDOW.width, bottom: WINDOW.height };
    if (isHeld && overlapShare(box, area) < 0.5) continue;
    if (tall.length + wide.length >= MAX_BOXES) return { tall, wide, cut, isUnsure: true };
    const { pointerEvents } = page.style(element);
    isUnsure ||= pointerEvents === "none" || element.closest("[inert]") !== null || page.style(element).getPropertyValue("interactivity") === "inert" || isTall && asksForHeight
      || layers.some((layer) => !layer.contains(element) && !element.contains(layer) && keepsOut(page, layer, element));

    const edges = frames.map((outer) => outer.getBoundingClientRect());
    // Making room for this box must not bring up what is cut off beside it.
    for (const [index, outer] of frames.entries()) {
      const edge = edges[index]!;
      const { overflowX, overflowY, contain } = page.style(outer);
      const [isShutX, isShutY] = [overflowX, overflowY].map((value) => /hidden|clip/.test(value) || /paint|strict|content/.test(contain));
      const isIn = (text: Text) => {
        for (let inner = text.parentElement; inner && inner !== outer; inner = inner.parentElement) if (inner === element || Math.max(...page.scrollOf(inner)) > 1) return false;
        return outer.contains(text);
      };
      const isOut = isOutside({ left: isShutX ? edge.left : -Infinity, right: isShutX ? edge.right : Infinity, top: isShutY ? edge.top : -Infinity, bottom: isShutY ? edge.bottom : Infinity });
      for (const text of page.texts) if (isIn(text)) page.collect(cut, text, isOut);
    }

    // Some places in a box stay out of sight however far one scrolls, or something lies in front of them all the time.
    const inside = { left: box.left + element.clientLeft, top: box.top + element.clientTop, right: box.left + element.clientLeft + element.clientWidth, bottom: box.top + element.clientTop + element.clientHeight };
    const sight = [...edges, ...(isHeld ? [area] : [])].reduce<Box>(meet, inside);
    const [up, aside] = [rangeOf(element, "top", isTall), rangeOf(element, "left", isWide)];
    const isStuck = (line: Box) => {
      const place = middle(line.left, line.right);
      return isTrapped(line, [], ...up, sight) || place - aside[1] >= sight.right || place - aside[0] < sight.left;
    };
    const covers = page.elements.filter((layer) => {
      if (layer.contains(element) || element.contains(layer)) return false;
      const over = meet(layer.getBoundingClientRect(), sight);
      return !isEmpty(over) && page.style(layer).visibility === "visible" && (isSolid(page.style(layer)) || layer.matches("img,svg,video,canvas,iframe,object,embed")) && liesOver(page, layer, element, over);
    }).map((layer) => layer.getBoundingClientRect());
    const moved = textsMovedBy(page, element);
    for (const text of moved) {
      page.collect(cut, text, isStuck);
      isUnsure ||= covers.length > 0 && page.linesOf(text).some((line) => !isStuck(line) && isTrapped(line, covers, ...up, sight));
    }

    /** Texts behind something that hangs on the boxes around this one, which are about to grow. */
    const hanging = isTall ? layers.filter((layer) => !layer.contains(element) && !element.contains(layer) && isSolid(page.style(layer))) : [];
    const others = hanging.length === 0 ? [] : page.texts.filter((text) => !element.contains(text));
    const findBehind = () => {
      const lines = others.map((text) => page.linesOf(text));
      return hanging.map((layer) => {
        const box = layer.getBoundingClientRect();
        return others.map((text, index) => lines[index]!.some((line) => overlapShare(line, box) >= 0.5) && !layer.contains(text));
      });
    };

    if (isTall) {
      tall.push(element);
      const before = findBehind();
      heighten(page, element);
      const after = before.some((texts) => texts.includes(true)) ? findBehind() : [];
      isUnsure ||= after.some((texts, layer) => texts.some((isBehind, text) => !isBehind && before[layer]![text]!));
    }
    if (!isWide) continue;
    wide.push({ box: element, left: Math.max(box.left, ...edges.map(({ left }) => left)), right: Math.min(box.right, ...edges.map(({ right }) => right)) });
    for (const outer of frames) page.pin(outer, { "overflow-x": "visible", "overflow-y": "clip" });
    // It grows to the side where its content goes on. What stands beside it stays where it is.
    const more = element.scrollWidth - element.clientWidth;
    const { direction, marginLeft, marginRight } = page.style(element);
    page.pin(element, {
      overflow: "visible", ...atLeast(page, element, "width", element.offsetWidth + more),
      ...(direction === "rtl" ? { "margin-left": `${px(marginLeft) - more}px` } : { "margin-right": `${px(marginRight) - more}px` }),
    });
  }
  // The picture shows every box from its beginning.
  isUnsure ||= page.elements.slice(1).some((element) => element !== owner && !element.matches(FORM_VALUES) && (Math.abs(element.scrollTop) > 1 || Math.abs(element.scrollLeft) > 1));
  return { tall, wide, cut, isUnsure };
}

/**
 * Makes what fills the window as high as the page, because it is there at every place of the page. Returns the
 * smaller boxes, and whether something may go on covering the page.
 */
function holdBars(page: Page, pinned: readonly HTMLElement[], height: number): { readonly bars: Bar[]; readonly isUnsure: boolean } {
  let isUnsure = false;
  const parts: Box[] = [];
  const behind = new Behind(page.view, []);
  for (const element of page.elements) {
    for (const part of PARTS) {
      const style = page.style(element, part);
      if (style.position !== "fixed") continue;
      const box = partBox(page.view, element, part);
      let isHeld = false;
      for (let outer: Element | null = element; outer && !isHeld; outer = outer.parentElement) isHeld = holdsFixed(outer, page.view);
      if (isHeld || !box) continue;
      if (isFull({ top: px(style.top), bottom: px(style.top) + px(style.height) })) page.pin(element, { bottom: "auto", "min-height": `${height}px`, "max-height": "none" }, part);
      else if (isSolid(style) && !(style.zIndex.startsWith("-") && page.texts.every((text) => page.linesOf(text).every((line) => behind.isHarmless(element, text.parentElement!, line, part))))) parts.push(box);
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
    if (layers.length === 0 || /\S/.test(element.textContent!)) {
      const smaller = smallerParts(page, element);
      if (smaller) bars.push(...smaller);
      else {
        const letters = page.texts.filter((text) => element.contains(text)).flatMap((text) => page.linesOf(text));
        // The picture shows it only behind the first window.
        isUnsure ||= layers.length === 0 || page.texts.some((text) => !element.contains(text) && page.linesOf(text).some((line) => line.top >= WINDOW.height && line.left < box.right && line.right > box.left
          && (!behind.isHarmless(element, text.parentElement!, line) || isTrapped(line, letters, ...wayOf(line, height)))));
      }
      continue;
    }
    page.pin(element, { top: page.style(element).top, bottom: "auto" });
    for (const layer of layers) if (layer.getBoundingClientRect().height < height) page.pin(layer, atLeast(page, layer, "height", height));
  }
  // Parts cannot be taken out of the picture one by one.
  const covers = [...parts, ...(parts.length > 0 ? bars.map(({ box }) => box) : [])];
  isUnsure ||= parts.length > 0 && page.texts.some((text) => !pinned.some((bar) => bar.contains(text)) && page.linesOf(text).some((line) => isTrapped(line, covers, ...wayOf(line, height))));
  return { bars, isUnsure };
}

/** The parts of a box that can cover something, if the box itself is empty and so is everything in it that fills the window. */
function smallerParts(page: Page, element: HTMLElement): Bar[] | null {
  if (!isEmptyPane(page, element)) return null;
  const found: Bar[] = [];
  for (const part of element.children as HTMLCollectionOf<HTMLElement>) {
    const box = extentOf(page, part);
    if (!box) continue;
    const smaller = isFull(box) ? smallerParts(page, part) : [{ element: part, box }];
    if (!smaller) return null;
    found.push(...smaller);
  }
  return found;
}

/** How far the page is moved up while a line is in the window, at least and at most. */
export function wayOf({ top, bottom }: Box, height: number): readonly [number, number] {
  const way = Math.max(0, height - WINDOW.height);
  const first = Math.min(way, Math.max(0, bottom - WINDOW.height));
  return [first, Math.max(first, Math.min(way, top))];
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
  // What is as high as a part of the box stays that high, as it does if one scrolls.
  const parts = [...element.querySelectorAll<HTMLElement>("*")].flatMap((part) => {
    const sizes = "computedStyleMap" in part ? part.computedStyleMap() : null;
    const isPart = (name: string) => String(sizes?.get(name) ?? "").includes("%");
    const { height, display } = page.style(part);
    if (!["height", "min-height", "max-height", "flex-basis"].some(isPart) || !height.endsWith("px") || /^table-|^inline$/.test(display)) return [];
    const isShort = isPart("max-height") && part.scrollHeight > part.clientHeight + 1;
    return [[part, {
      ...(isPart("height") ? { height } : {}), ...(isPart("min-height") ? { "min-height": height } : {}), ...(isPart("max-height") ? { "max-height": isShort ? height : "none" } : {}),
      ...(isPart("flex-basis") && /^column/.test(page.style(part.parentElement!).flexDirection) ? { "flex-basis": height } : {}),
    }] as const];
  });
  for (const [part, values] of parts) page.pin(part, values);
  // Some content grows with its box all the same.
  for (let turn = 0; turn < 2 && element.scrollHeight > element.clientHeight + 1; turn += 1) page.pin(element, atLeast(page, element, "height", element.offsetHeight + element.scrollHeight - element.clientHeight));
  const end = element.getBoundingClientRect().bottom;
  for (const { box, gap } of around) {
    const now = box.getBoundingClientRect();
    if (now.bottom < end + gap - 1) page.pin(box, atLeast(page, box, "height", end + gap - now.top));
  }
}
