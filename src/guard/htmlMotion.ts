import { heightOf, WINDOW } from "./htmlFrame";
import { around, edgeOf, extentOf, holdsFixed, isInWindow, isSolid, partBox, type Page } from "./htmlPage";
import type { Box } from "./ink";
import { parseColor } from "./visibility";

/** Brings the animations of a web page to rest, and finds out what they do to its texts before. */

/** A person looks at a page for about this long, in milliseconds. */
const PATIENCE = 29_870;
/** An animation is looked at in at least this many moments, and at least once between two of its steps. */
const MOMENTS = 12;
/** With fewer elements in it than this, something is measured in each moment. */
const SMALL = 60;
/** Texts can take turns. With less time than this in each round, in milliseconds, nobody can read one. */
const MIN_TIME = 1000;
/** The same for texts that follow the scrolling, as a part of the way. */
const MIN_SHARE = 0.25;
/** With less than this part of that, nobody notices that there is a text. */
const BLINK = 0.3;

/** Changes of these leave the colours of a box as they are. */
const ONLY_PLACED = /^(?:transform|translate|scale|rotate|opacity|offset\w*|top|right|bottom|left|inset\w*|margin\w*|width|height|border\w*Radius|backgroundPosition\w*)$/;

/** Belongs to every step of an animation, or to nothing one can see. */
const NOTHING = /^(?:offset|computedOffset|easing|composite|cursor|caretColor)$/;
/** Changes that leave a text readable, unless they reach far. */
const EDGES = /^(?:boxShadow|outline\w*|border\w*(?:Color|Radius)|strokeDash\w*)$/;
/** Changes the place or the size of a box. */
const PLACE = /^(?:transform|translate|rotate|scale|top|left|right|bottom|inset\w*|margin\w*|width|height|offset[A-Z]\w*|perspective)$/;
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
  /** It moves, but keeps its colours. */
  readonly isSteady: boolean;
}

export interface Motions {
  /** What never comes to rest. */
  readonly moving: ReadonlyMap<Element, Turn>;
  /** All places something passes on its way. */
  readonly restless: readonly Restless[];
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

/** A person could see it at this moment, as far as its own settings tell. */
function isThere(page: Page, element: Element): boolean {
  const { opacity, visibility } = page.style(element);
  const box = element.getBoundingClientRect();
  return Number(opacity) >= 0.3 && visibility === "visible" && isInWindow(box) && box.right - box.left > 1 && box.bottom - box.top > 1;
}

/** The colours of an animated gradient are all bright or all dark enough. A white one in letters on white is not. */
function isEven(image: string): boolean {
  const lights = (image.match(/(?:rgb|color|ok|la|lc|h)[\w-]*\([^()]*\)/g) ?? []).map((color) => {
    const [r, g, b, alpha] = parseColor(color);
    return alpha < 0.5 ? 255 : (r * 2 + g * 5 + b) / 8;
  });
  return !image.includes("url(") && Math.max(...lights) - Math.min(...lights) < 130;
}

/** What an animation can change about the look of a text, written down. */
function lookOf(page: Page, element: Element, names: readonly string[]): string {
  const style = page.style(element);
  return names.map((name) => {
    if (/^(?:opacity|visibility)$/.test(name) || PLACE.test(name) || EDGES.test(name)) return "";
    if (/^backgroundPosition/.test(name) && isEven(style.backgroundImage)) return "";
    // Glowing letters stay readable, as long as there are letters.
    if (name === "textShadow" && parseColor(style.webkitTextFillColor)[3] > 0.1) return "";
    if (name === "filter" && !/blur|opacity|brightness|contrast|invert|url/.test(style.filter)) return "";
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

/** Stops every animation where it is after half a minute, or at the end of the way. */
export function stopAnimations(page: Page): Motions {
  const moving = new Map<Element, Turn>();
  const restless: Restless[] = [];
  for (const drawing of page.doc.querySelectorAll("svg")) {
    if (drawing.ownerSVGElement || !drawing.querySelector("animate,animateTransform,animateMotion,set")) continue;
    drawing.pauseAnimations();
    drawing.setCurrentTime(PATIENCE / 1000);
    restless.push({ box: drawing.getBoundingClientRect(), element: drawing, part: null, source: drawing, share: 1, isSteady: false, isAtRest: true });
  }
  const motions = page.doc.getAnimations().flatMap((animation) => {
    const motion = stop(page, animation);
    return motion && motion.names.length > 0 && !(motion.names.every((name) => name === "opacity") && isGentle(animation.effect as KeyframeEffect)) ? [motion] : [];
  });
  for (const motion of motions) {
    const { target, part, names, show, room, from, to } = motion;
    const own = target.getBoundingClientRect();
    const whole = part ? null : extentOf(page, target);
    // Measuring takes its time. Something large keeps the edges that it has at rest.
    const isMeasured = own.width === 0 || own.height === 0 || target.getElementsByTagName("*").length < SMALL;
    const mayReach = !names.every((name) => EDGES.test(name));
    let last: Box | null = null;
    /** Passes on a place, and all between it and the one before if it follows the scrolling. */
    const pass = (whole: Box | null, share: number, isAtRest = false) => {
      const box = whole && cutBy(page, whole, target, part);
      // On a long way, a text can be in the window for a small part of it, and be covered just then.
      if (box) restless.push({ box: room !== null && last ? around([box, last])! : box, element: target, part, source: motion, share: room === null || isAtRest ? share : 1, isSteady: names.every((name) => ONLY_PLACED.test(name)), isAtRest });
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
      if (!mayReach && edge <= 20) return;
      if (isMeasured || !whole) {
        pass(extentOf(page, target), share, isAtRest);
        return;
      }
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
      const now = lookOf(page, target, names);
      looks.set(now, (looks.get(now) ?? 0) + share);
      if (room !== null) final = moment === moments.at(-1)!.moment ? to : moment;
    }
    show(final);
    last = null;
    look(0, true);
    if (part) continue;
    looks.delete(lookOf(page, target, names));
    const other = moving.get(target);
    const least = to === 100 ? MIN_SHARE : MIN_TIME / (to - from);
    const isShort = seen < all * least;
    const share = all === 0 || seen < all * least * BLINK ? 0 : seen / all;
    moving.set(target, { share: Math.min(share, other?.share ?? 1), isRare: share < 1 && isShort || looks.size > 0 || other?.isRare === true });
  }
  return { moving, restless };
}
