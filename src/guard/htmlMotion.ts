import { Behind } from "./htmlBehind";
import { heightOf, WINDOW } from "./htmlFrame";
import { around, colorsIn, edgeOf, extentOf, holdsFixed, isInWindow, isSolid, layersOf, lengthOf, partBox, px, type Page } from "./htmlPage";
import type { Box } from "./ink";
import { contrastRatio, parseColor } from "./visibility";

/** Brings the animations of a web page to rest, and finds out what they do to its texts before. */

/** A person looks at a page for about this long, in milliseconds. */
const PATIENCE = 29_870;
/** An animation is looked at in at least this many moments, and at least once between two of its steps. */
const MOMENTS = 12;
/** So many elements are measured in all moments together. This takes a few seconds. */
const MAX_MEASURED = 100_000;
/** Changes of these leave everything where it is. */
const STILL = /^(?:opacity|color|fill|stroke|background\w*|border\w*Color|textShadow|webkitTextFillColor)$/;
/** Texts can take turns. With less time than this in each round, in milliseconds, nobody can read one. */
const MIN_TIME = 1000;
/** The same for texts that follow the scrolling, as a part of the way. */
const MIN_SHARE = 0.25;
/** With less than this part of that, nobody notices that there is a text. */
const BLINK = 0.3;

/** Changes of these leave the colours of a box as they are. */
const ONLY_PLACED = /^(?:transform|translate|scale|rotate|opacity|offset\w*|top|right|bottom|left|inset\w*|margin\w*|width|height|border\w*Radius|backgroundPosition\w*|d|c?[xy]|r[xy]?|strokeDash\w*|strokeWidth)$/;
/** The same for the attributes of a shape. */
const ONLY_SHAPED = /^(?:d|[cr]?[xy]|r|points|width|height|[xy][12]|transform|opacity|stroke-(?:dash\w+|width))$/;
/** Parts of a drawing that something elsewhere on the page can use. */
const USED_ELSEWHERE = "filter,clipPath,mask,pattern,linearGradient,radialGradient,marker,symbol,defs";

/** Belongs to every step of an animation, or to nothing one can see. */
const NOTHING = /^(?:offset|computedOffset|easing|composite|cursor|caretColor)$/;
/** Changes that leave a text readable, unless they reach far. */
const EDGES = /^(?:boxShadow|outline\w*|border\w*(?:Color|Radius)|strokeDash\w*)$/;
/** Changes the place or the size of a box. */
const PLACE = /^(?:transform|translate|rotate|scale|top|left|right|bottom|inset\w*|margin\w*|width|height|offset[A-Z]\w*|perspective)$/;
/** Changes of these matter only if they bring the colours of a text and of its ground near each other. */
const COLORS = /^(?:color|webkitTextFillColor|backgroundColor|backgroundPosition\w*)$/;
/** With more moving shapes than this, the whole drawing counts as one. */
const MAX_SHAPES = 50;
/** Nobody can read a line of which no more than this shows, in pixels. */
const EDGE = 8;
/** So many shadows in the colour of the letters fill them up. */
const DENSE = 5;
/** With one of these, a box lies in front of its neighbours. */
const LIFTS = /^(?:opacity|transform|translate|rotate|scale|filter|backdropFilter)$/;

interface Turn {
  /** Part of the time in which it can be seen. */
  readonly share: number;
  /** It comes for a short time only, or looks different at other times. */
  readonly isRare: boolean;
}

export interface Restless {
  readonly box: Box;
  readonly element: Element;
  /** Set if only a part of the element such as `::before` moves. What this does to the text of the element is not known. */
  readonly part: string | null;
  /** The animation it belongs to. */
  readonly source: object;
  /** It is there in the picture. */
  readonly isAtRest: boolean;
  /** Part of the time in which it is there. */
  readonly share: number;
  /** How dense it is then, from 0 to 1. */
  readonly opacity: number;
  /** It moves, but keeps its colours. */
  readonly isSteady: boolean;
}

export interface Motions {
  /** What never comes to rest. */
  readonly moving: ReadonlyMap<Element, Turn>;
  /** All places something passes on its way. */
  readonly restless: readonly Restless[];
  /** There was too much to measure all of it. */
  readonly isUnsure: boolean;
}

interface Motion {
  readonly target: Element;
  readonly part: string | null;
  readonly names: readonly string[];
  /** In milliseconds, or in percent of the way if it follows the scrolling. */
  readonly show: (moment: number) => void;
  readonly from: number;
  readonly to: number;
  /** Moments between which something else can happen. */
  readonly steps: readonly number[];
  /** How far the window moves for it, or null if it follows the time. */
  readonly room: number | null;
}

const namesOf = (effect: KeyframeEffect): string[] => [...new Set(effect.getKeyframes().flatMap((step) => Object.keys(step)))].filter((name) => !NOTHING.test(name));
const isGentle = (effect: KeyframeEffect): boolean => effect.getKeyframes().every(({ opacity }) => opacity === undefined || Number(opacity) >= 0.5);

/** The elements, or parts of them, that lie in front of their neighbours because of an animation, even after it has come to rest. */
export function liftedIn(doc: Document): ReadonlyMap<Element, ReadonlySet<string>> {
  const found = new Map<Element, Set<string>>();
  for (const { effect } of doc.getAnimations()) {
    const { target, pseudoElement } = effect as KeyframeEffect;
    if (target && namesOf(effect as KeyframeEffect).some((name) => LIFTS.test(name))) found.set(target, (found.get(target) ?? new Set()).add(pseudoElement ?? ""));
  }
  return found;
}

/** Opacity of an element and all around it. */
function opacityOf(page: Page, element: Element): number {
  let all = 1;
  for (let outer: Element | null = element; outer; outer = outer.parentElement) all *= Number(page.style(outer).opacity);
  return all;
}

/** A person could see it at this moment, as far as its own settings and the boxes around it tell. */
function isThere(page: Page, element: Element): boolean {
  if (page.style(element).visibility !== "visible" || opacityOf(page, element) < 0.3) return false;
  const whole = element.getBoundingClientRect();
  const box = cutBy(page, whole, element, null);
  // Seen from the side, or made very small.
  const { offsetWidth = 0, offsetHeight = 0 } = element as Partial<HTMLElement>;
  const isTiny = whole.width * whole.height < offsetWidth * offsetHeight * 0.1;
  if (box === null || isTiny || !isInWindow(box) || box.bottom <= 0) return false;
  const [width, height] = [box.right - box.left, box.bottom - box.top];
  // Only the edge of a line can be left of a text that is cut off.
  const isCut = !/^visible/.test(page.style(element).overflowX) || !/^visible/.test(page.style(element).overflowY) || width < whole.width - 1 || height < whole.height - 1;
  const least = (size: number) => (isCut ? Math.max(1, Math.min(EDGE, size * 0.8)) : 1);
  return width > least(element.scrollWidth) && height > least(element.scrollHeight);
}

const isInset = (shadow: string): boolean => shadow.includes("inset") && lengthOf(shadow) > 20;

/** What an animation can change about the look of a text, written down. */
function lookOf(page: Page, element: Element, names: readonly string[], behind: Behind): string {
  const style = page.style(element);
  return names.map((name) => {
    if (name === "boxShadow") return layersOf(style.boxShadow).filter(isInset).join();
    if (/^(?:opacity|visibility)$/.test(name) || PLACE.test(name) || EDGES.test(name)) return "";
    if (COLORS.test(name) && behind.isReadableIn(element)) return "";
    // Glowing letters stay readable, as long as there are letters.
    const fill = parseColor(style.webkitTextFillColor);
    if (name === "textShadow" && fill[3] > 0.1 && layersOf(style.textShadow).filter((shadow) => colorsIn(shadow).some((color) => color[3] > 0.5 && contrastRatio(color, fill) < 1.5) && px(/px [\d.-]+px ([\d.]+)/.exec(shadow)?.[1]) <= px(style.fontSize)).length < DENSE) return "";
    if (name === "filter" && !/blur|opacity|brightness|contrast|invert|grayscale|sepia|saturate|url/.test(style.filter)) return "";
    return name.startsWith("--") ? style.getPropertyValue(name) : String(style[name as keyof CSSStyleDeclaration]);
  }).join("|");
}

const numberOf = (value: unknown): number => (typeof value === "object" && value && "value" in value ? Number(value.value) : Number(value ?? 0));

/** Stops one animation. Returns what is left to look at if it would still go on. */
function stop(page: Page, animation: Animation): Motion | null {
  const { doc } = page;
  const effect = animation.effect as KeyframeEffect | null;
  const target = effect?.target;
  if (!effect || !target) return null;
  const { timeline } = animation as { readonly timeline: { readonly source?: Element | null } | null };
  const steps = effect.getKeyframes().map(({ computedOffset }) => computedOffset);
  const names = namesOf(effect);
  if (timeline !== doc.timeline) {
    const scroller = timeline?.source;
    const isWindow = scroller === doc.scrollingElement;
    const way = !scroller ? 0 : isWindow ? heightOf(doc) - WINDOW.height : Math.max(...page.scrollOf(scroller));
    const { overflowY } = page.style(scroller ?? target);
    if (way <= 1 || isWindow && /hidden|clip/.test(overflowY)) {
      // It follows something that nobody can move. If there is more in there, it has a place all the same, usually the first one.
      const now = animation.currentTime;
      if (now === null || !scroller || scroller.scrollHeight <= scroller.clientHeight && scroller.scrollWidth <= scroller.clientWidth) animation.cancel();
      else {
        animation.pause();
        animation.currentTime = now;
      }
      return null;
    }
    animation.pause();
    const { percent } = (globalThis as unknown as { CSS: { percent(value: number): CSSNumberish } }).CSS;
    return {
      target, part: effect.pseudoElement, names, from: 0, to: 100, steps: steps.map((step) => step * 100), room: isWindow && timeline?.constructor.name === "ScrollTimeline" ? way : null,
      show: (moment) => { animation.currentTime = percent(moment); },
    };
  }
  const waits = page.style(target, effect.pseudoElement).getPropertyValue("animation-trigger");
  if (animation.playState === "paused" && /^(?:none)?$/.test(waits)) return null;
  animation.pause();
  const timing = effect.getComputedTiming();
  const [end, round, delay] = [numberOf(timing.endTime), numberOf(timing.duration), numberOf(timing.delay)];
  animation.currentTime = Math.min(PATIENCE, end);
  if (end <= PATIENCE) return null;
  // One round, or as much of it as anybody waits for. It can also run backwards.
  const from = Math.max(0, PATIENCE - round);
  const first = Math.floor((from - delay) / round);
  const moments = [0, 1, 2].flatMap((turn) => [...steps, ...steps.map((step) => 1 - step)].map((step) => delay + (first + turn + step) * round));
  return { target, part: effect.pseudoElement, names, from, to: PATIENCE, steps: [delay, ...moments], room: null, show: (moment) => { animation.currentTime = moment; } };
}

/** Moments to look at an animation, each with the part of the time it stands for. */
function momentsOf({ from, to, steps }: Motion): { readonly moment: number; readonly share: number }[] {
  const edges = [...new Set([from, ...steps.filter((step) => step > from && step < to), to])].sort((a, b) => a - b);
  return edges.slice(1).flatMap((end, index) => {
    const start = edges[index]!;
    const count = Math.max(1, Math.ceil((end - start) / (to - from) * MOMENTS));
    return Array.from({ length: count }, (_, at) => ({ moment: start + (at + 0.5) * (end - start) / count, share: (end - start) / count / (to - from) }));
  });
}

/** What is left of a place after the boxes around it have cut off what stands out of them. Null if that is nothing. */
function cutBy(page: Page, place: Box, target: Element, part: string | null): Box | null {
  let { left, top, right, bottom } = place;
  let { position } = page.style(target, part);
  for (let outer = part ? target : target.parentElement; outer && outer !== page.doc.body && outer !== page.doc.documentElement; outer = outer.parentElement) {
    const style = page.style(outer);
    if (style.display === "contents") continue;
    // Taken out of the page, it can stand outside of boxes that are not the measure for its place.
    if ((position === "fixed" || position === "absolute" && style.position === "static") && !holdsFixed(outer, page.view)) continue;
    ({ position } = style);
    if (outer.namespaceURI === page.doc.body.namespaceURI ? !/^(?:(?:inline-)?(?:block|flex|grid)|flow-root|list-item|table-cell)$/.test(style.display) : outer.localName !== "svg") continue;
    const area = outer.getBoundingClientRect();
    const isCut = (overflow: string) => overflow === "hidden" || overflow === "clip" && /^(?:|0px|content-box|padding-box)$/.test(style.getPropertyValue("overflow-clip-margin"));
    if (isCut(style.overflowX)) [left, right] = [Math.max(left, area.left), Math.min(right, area.right)];
    if (isCut(style.overflowY)) [top, bottom] = [Math.max(top, area.top), Math.min(bottom, area.bottom)];
  }
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

/** The room of a shape with its outline. */
function shapeBox(page: Page, shape: Element): Box {
  const { left, top, right, bottom } = shape.getBoundingClientRect();
  const { a = 1, b = 0, c = 0, d = 1 } = "getScreenCTM" in shape ? (shape as SVGGraphicsElement).getScreenCTM() ?? {} : {};
  const { stroke, strokeWidth } = page.style(shape);
  const edge = stroke === "none" ? 0 : px(strokeWidth) * Math.max(Math.hypot(a, b), Math.hypot(c, d));
  return { left: left - edge, top: top - edge, right: right + edge, bottom: bottom + edge };
}

/** Stops the drawings in which something moves by itself. Returns true if this can change something outside of them. */
function stopDrawings(page: Page, restless: Restless[]): boolean {
  let isUnsure = false;
  const nameIn = (link: Element) => (link.getAttribute("href") ?? link.getAttribute("xlink:href") ?? "").replace(/^#/, "");
  const reused = new Set([...page.doc.querySelectorAll("use")].map(nameIn));
  const steps = new Map<SVGSVGElement, SVGAnimationElement[]>();
  for (const step of page.doc.querySelectorAll<SVGAnimationElement>("animate,animateTransform,animateMotion,set")) {
    let drawing = step.ownerSVGElement;
    while (drawing?.ownerSVGElement) drawing = drawing.ownerSVGElement;
    if (drawing) steps.set(drawing, [...steps.get(drawing) ?? [], step]);
  }
  for (const [drawing, all] of steps) {
    drawing.pauseAnimations();
    drawing.setCurrentTime(PATIENCE / 1000);
    const targets = [...new Set(all.map(({ targetElement }) => targetElement))].filter((target) => target !== null);
    /** Draws something away from its own place. */
    const isElsewhere = (shape: Element) => {
      const { markerStart, markerMid, markerEnd, filter } = page.style(shape);
      return [markerStart, markerMid, markerEnd, filter].some((value) => value && value !== "none");
    };
    /** Does not wait for something else, or for longer than anybody looks. */
    const isPrompt = (step: Element) => /^(?:|-?[\d.]+m?s)$/.test(step.getAttribute("begin")?.trim() ?? "") && px(step.getAttribute("begin") ?? "") * (step.getAttribute("begin")?.trim().endsWith("ms") ? 1 : 1000) < PATIENCE;
    const isSteady = all.every(isPrompt) && !targets.some((target) => [target, ...target.querySelectorAll("*")].some(isElsewhere)) && all.every((step) => step.localName !== "animate" && step.localName !== "set" || ONLY_SHAPED.test(step.getAttribute("attributeName") ?? ""));
    const add = (box: Box, element: Element, share: number, isAtRest = false) => restless.push({ box, element, part: null, source: drawing, share, opacity: 1, isSteady, isAtRest });
    if (isSteady && targets.length <= MAX_SHAPES && targets.every((target) => drawing.contains(target) && !target.closest(USED_ELSEWHERE))) {
      const look = (time: number, share: number, isAtRest = false) => {
        drawing.setCurrentTime(time / 1000);
        for (const target of targets) add(shapeBox(page, target), target, share, isAtRest);
      };
      for (let at = 0; at < 2 * MOMENTS; at += 1) look((at + 0.5) * PATIENCE / 2 / MOMENTS, 0.5 / MOMENTS);
      look(PATIENCE, 0, true);
    } else add(drawing.getBoundingClientRect(), drawing, 1, true);
    const names = new Set<string>();
    for (const { targetElement } of all) {
      isUnsure ||= targetElement !== null && !drawing.contains(targetElement);
      for (let outer: Element | null = targetElement; outer && !targetElement!.closest(USED_ELSEWHERE); outer = outer.parentElement) isUnsure ||= reused.has(outer.id) && outer.id !== "";
      for (let outer: Element | null = targetElement?.closest(USED_ELSEWHERE) ?? null; outer; outer = outer.parentElement?.closest(USED_ELSEWHERE) ?? null) names.add(outer.id);
      if (targetElement?.closest(USED_ELSEWHERE)) for (const { id } of targetElement.closest(USED_ELSEWHERE)!.querySelectorAll("[id]")) names.add(id);
    }
    names.delete("");
    const isUsing = (element: Element) => {
      const { filter, clipPath, maskImage, fill, stroke } = page.style(element);
      return [filter, clipPath, maskImage, fill, stroke].some((value) => [...value.matchAll(/url\("#([^"]*)"\)/g)].some(([, name]) => names.has(name!))) || names.has(nameIn(element));
    };
    isUnsure ||= names.size > 0 && page.elements.some((element) => !drawing.contains(element) && isUsing(element));
  }
  return isUnsure;
}

/** Stops every animation where it is after half a minute, or at the end of the way. */
export function stopAnimations(page: Page): Motions {
  const moving = new Map<Element, Turn>();
  const restless: Restless[] = [];
  const isUnsure = stopDrawings(page, restless);
  const gentle = new Set<Motion>();
  const motions = page.doc.getAnimations().flatMap((animation) => {
    const motion = stop(page, animation);
    if (!motion || motion.names.length === 0) return [];
    if (motion.names.every((name) => name === "opacity") && isGentle(animation.effect as KeyframeEffect)) gentle.add(motion);
    return [motion];
  });
  /** What moves with it, or in it. They have to be looked at together. */
  const others = new Map<Motion, readonly Motion[]>();
  const timed = motions.filter(({ room, to }) => room === null && to === PATIENCE);
  const byTarget = new Map<Element, Motion[]>();
  for (const motion of timed) byTarget.set(motion.target, [...byTarget.get(motion.target) ?? [], motion]);
  for (const motion of timed) {
    for (let outer: Element | null = motion.target; outer; outer = outer.parentElement) {
      for (const other of byTarget.get(outer) ?? []) {
        if (other === motion) continue;
        others.set(motion, [...others.get(motion) ?? [], other]);
        if (outer !== motion.target) others.set(other, [...others.get(other) ?? [], motion]);
      }
    }
  }
  const behind = new Behind(page.view, []);
  let measured = 0;
  for (const motion of motions) {
    const { target, part, names, room, from, to } = motion;
    const show = (moment: number) => {
      motion.show(moment);
      for (const other of others.get(motion) ?? []) other.show(moment);
    };
    const own = target.getBoundingClientRect();
    const whole = part ? null : extentOf(page, target);
    const isStill = whole !== null && names.every((name) => STILL.test(name));
    const size = 1 + target.getElementsByTagName("*").length;
    const mayReach = !names.every((name) => EDGES.test(name)) || part === null && ["top", "right", "bottom", "left"].some((side) => px(page.style(target).getPropertyValue(`border-${side}-width`)) >= 8);
    let last: Box | null = null;
    /** Passes on a place, and all between it and the one before if it follows the scrolling. */
    const pass = (whole: Box | null, share: number, isAtRest = false) => {
      const box = whole && cutBy(page, whole, target, part);
      // On a long way, a text can be in the window for a small part of it, and be covered just then.
      if (box) restless.push({ box: room !== null && last ? around([box, last])! : box, element: target, part, source: motion, share: room === null || isAtRest ? share : 1, opacity: opacityOf(page, target) * (part ? Number(page.style(target, part).opacity) : 1), isSteady: names.every((name) => ONLY_PLACED.test(name)), isAtRest });
      last = box;
    };
    const looks = new Map<string, number>();
    let [seen, all] = [0, 0];
    let final = to;
    const moments = momentsOf(motion);
    const look = (share: number, isAtRest = false) => {
      if (part) {
        if (isSolid(page.style(target, part))) pass(partBox(page.view, target, part), share, isAtRest);
        return;
      }
      const edge = edgeOf(page.style(target));
      if (!mayReach && edge <= 20 && !layersOf(page.style(target).boxShadow).some(isInset)) return;
      if (!isStill) measured += size;
      if (!isStill && measured <= MAX_MEASURED) {
        pass(extentOf(page, target), share, isAtRest);
        return;
      }
      if (!whole) return;
      const box = target.getBoundingClientRect();
      const [left, top, right, bottom] = [own.left - whole.left, own.top - whole.top, whole.right - own.right, whole.bottom - own.bottom].map((more) => Math.max(edge, more)) as [number, number, number, number];
      pass({ left: box.left - left, top: box.top - top, right: box.right + right, bottom: box.bottom + bottom }, share, isAtRest);
    };
    for (const { moment, share } of moments) {
      show(moment);
      look(share);
      if (part) continue;
      const box = target.getBoundingClientRect();
      // Where it follows the window, only the moments count in which its place is in the window.
      const place = (room ?? 0) * moment / 100;
      if (room !== null && (box.bottom <= place || box.top >= place + WINDOW.height)) continue;
      all += share;
      if (isThere(page, target)) seen += share;
      const now = lookOf(page, target, names, behind);
      looks.set(now, (looks.get(now) ?? 0) + share);
      if (room !== null) final = moment === moments.at(-1)!.moment ? to : moment;
    }
    show(final);
    last = null;
    look(0, true);
    if (part) continue;
    looks.delete(lookOf(page, target, names, behind));
    const other = moving.get(target);
    const least = to === 100 ? MIN_SHARE : MIN_TIME / (to - from);
    const isShort = seen < all * least;
    const share = all === 0 || seen < all * least * BLINK ? 0 : seen / all;
    const isRare = share < 1 && isShort || looks.size > 0 || other?.isRare === true;
    if (isRare || !gentle.has(motion)) moving.set(target, { share: Math.min(share, other?.share ?? 1), isRare });
  }
  return { moving, restless, isUnsure: isUnsure || measured > MAX_MEASURED };
}
