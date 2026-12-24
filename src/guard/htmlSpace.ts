/** How the elements of a web page are turned in space. A picture shows them flat. */

/** What is in it is turned in one space with it. Several other settings make a box flat again. */
export function sharesSpace(element: Element, view: Window): boolean {
  const { transformStyle, overflowX, overflowY, opacity, filter, clip, clipPath, isolation, maskImage, mixBlendMode, contain, willChange } = view.getComputedStyle(element);
  return transformStyle === "preserve-3d" && overflowX === "visible" && overflowY === "visible" && Number(opacity) === 1 && clip === "auto" && isolation === "auto"
    && mixBlendMode === "normal" && [filter, clipPath, maskImage].every((value) => !value || value === "none") && !/paint|strict|content/.test(contain) && !/opacity|filter|mask|clip/.test(willChange);
}

/** How an element is turned in space, together with the boxes around it that share the same space. */
export function spaceOf(element: Element, view: Window): DOMMatrix {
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
export function isSlanted(element: Element, view: Window): boolean {
  let all = new DOMMatrix();
  for (let outer: Element | null = element; outer; outer = outer.parentElement) {
    const { transform } = view.getComputedStyle(outer);
    if (transform !== "none") all = new DOMMatrix(transform).multiply(all);
  }
  return Math.abs(all.a * all.d - all.b * all.c) < 0.35 * Math.hypot(all.a, all.b) * Math.hypot(all.c, all.d);
}

export function showsBack(element: Element, view: Window): boolean {
  const m = spaceOf(element, view);
  const face = m.m11 * m.m22 - m.m12 * m.m21;
  const volume = m.m31 * (m.m12 * m.m23 - m.m13 * m.m22) - m.m32 * (m.m11 * m.m23 - m.m13 * m.m21) + m.m33 * face;
  return face * volume < 0;
}

/** With one of these, everything in an element lies over or under the things beside it as one. */
const LAYERS = ["filter", "backdropFilter", "clipPath", "maskImage", "webkitMaskBoxImageSource", "webkitBoxReflect", "viewTransitionName"] as const;
const LAYER_CHANGES = /^(?:opacity|filter|backdropFilter)$/;
/** These need a box that is no piece of a line. */
const TURNS = ["transform", "translate", "rotate", "scale", "perspective", "offsetPath"] as const;
const TURN_CHANGES = /^(?:transform|translate|rotate|scale|perspective|offset[A-Z]\w*)$/;
const BOX = /^(?:block|flow-root|flex|grid|list-item|table|table-cell|inline-(?:block|flex|grid|table))$/;

/** The number that puts an element over or under others, or null if it has none that counts. */
function levelOf(element: Element, view: Window, part: string | null = null): number | null {
  const { position, zIndex } = view.getComputedStyle(element, part);
  if (zIndex === "auto") return null;
  let outer = part ? element : element.parentElement;
  while (outer && view.getComputedStyle(outer).display === "contents") outer = outer.parentElement;
  return position !== "static" || outer && /flex|grid/.test(view.getComputedStyle(outer).display) ? Number(zIndex) : null;
}

const isDrawing = (element: Element): boolean => element.localName === "svg" && element.namespaceURI !== element.ownerDocument.documentElement.namespaceURI;

/** Tells whether everything in it lies over or under the things beside it as one. Null if that is hard to tell. */
function isStack(element: Element, view: Window): boolean | null {
  const style = view.getComputedStyle(element);
  // Shapes lie in their drawing, whatever they are set to.
  if (style.display === "contents" || "ownerSVGElement" in element && element.ownerSVGElement) return false;
  const values = style as unknown as Readonly<Record<string, string | undefined>>;
  const isSet = (name: string) => !/^(?:none)?$/.test(values[name] ?? "");
  const changed = element.getAnimations().flatMap(({ effect }) => (effect as KeyframeEffect).getKeyframes().flatMap((step) => Object.keys(step)));
  if (levelOf(element, view) !== null || /fixed|sticky/.test(style.position) || Number(style.opacity) < 1 || style.mixBlendMode !== "normal" || style.isolation === "isolate" || style.transformStyle === "preserve-3d" || LAYERS.some(isSet) || changed.some((name) => LAYER_CHANGES.test(name))) return true;
  const willChange = style.willChange.split(", ").filter((name) => !/^(?:|auto|contents|scroll-position)$/.test(name));
  if (TURNS.some(isSet) || changed.some((name) => TURN_CHANGES.test(name)) || /paint|layout|strict|content/.test(style.contain) || !/^(?:visible)?$/.test(style.contentVisibility)
    || willChange.length > 0 && willChange.every((name) => /^(?:transform|translate|rotate|scale|opacity|filter)$/.test(name))) return BOX.test(style.display) || isDrawing(element) || null;
  return willChange.length > 0 || !/^(?:normal)?$/.test(style.containerType) ? null : false;
}

/** Ordinary content lies over what has a number below zero, and under all else that has one or is moved from its place. */
const ORDINARY = -0.5;

interface Rank {
  readonly level: number;
  /** Nothing in it can lie higher or lower than the whole. */
  readonly isOne: boolean;
}

/** How high an element lies among what is in the smallest box around both. Null if that is hard to tell. */
function rankOf(element: Element | null, other: Element, view: Window): Rank | null {
  let rank: Rank = { level: ORDINARY, isOne: false };
  let hasStack = false;
  for (let outer = element; outer && !outer.contains(other); outer = outer.parentElement) {
    if (outer.assignedSlot) return null;
    const isOne = isStack(outer, view);
    if (isOne === null) return null;
    const { position, display } = view.getComputedStyle(outer);
    const isPlaced = position !== "static" && display !== "contents";
    if (isOne || isDrawing(outer)) {
      // Of several, only the outermost one counts here.
      rank = { level: isOne ? levelOf(outer, view) ?? 0 : isPlaced ? 0 : ORDINARY, isOne: true };
      hasStack = true;
    } else if (!hasStack && isPlaced) rank = { level: 0, isOne: rank.isOne };
  }
  return rank;
}

/** True if the element, or its part such as `::before`, lies below the other one for sure. */
export function liesBelow(element: Element, other: Element, view: Window, part: string | null = null): boolean {
  if (element.getRootNode() !== other.getRootNode()) return false;
  const ways = [element, other].map((start, index) => {
    const way: Element[] = [];
    for (let outer: Element | null = start; outer && !outer.contains(index === 0 ? other : element); outer = outer.parentElement) way.push(outer);
    return way;
  });
  // Turned in one space, they lie as near as they are moved.
  if ((part ? [element, ...ways[0]!] : ways[0]!).some((outer) => [outer, outer.parentElement].some((box) => box && view.getComputedStyle(box).transformStyle === "preserve-3d"))) return false;
  const inner = rankOf(element, other, view);
  const theirs = rankOf(other, element, view);
  if (!inner || !theirs) return false;
  // A part is never as low as ordinary content for sure. In a layer of its own element, it lies as high as that.
  const mine = part && !inner.isOne ? { level: levelOf(element, view, part) ?? 0, isOne: true } : inner;
  if (!mine.isOne || mine.level !== theirs.level) return mine.isOne && mine.level < theirs.level;
  // In one row, what comes later lies higher.
  if (mine.level === ORDINARY || ways.flat().some((outer) => view.getComputedStyle(outer).order !== "0")) return false;
  // The heading of a `<details>` comes first wherever it stands in the file.
  if (ways.flat().some((outer) => outer.localName === "summary")) return false;
  if (element.contains(other)) return part === "::before" && view.getComputedStyle(element, part).order === "0";
  return (element.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

/** Size of the letters as they are drawn, after all changes of the size of the boxes around them. In pixels. */
export function drawnSize(element: Element, view: Window): number {
  const size = Number.parseFloat(view.getComputedStyle(element).fontSize) || 0;
  let by = 1;
  const drawing = element.closest("svg");
  if (drawing && "getScreenCTM" in element) {
    const { a, b, c, d } = (element as SVGGraphicsElement).getScreenCTM() ?? new DOMMatrix();
    return size * Math.sqrt(Math.abs(a * d - b * c));
  }
  for (let outer: Element | null = element; outer; outer = outer.parentElement) {
    const { transform, scale, display } = view.getComputedStyle(outer);
    // Without a box of its own, nothing is there to change.
    if (display === "inline" || display === "contents") continue;
    if (transform !== "none") {
      const { a, b, c, d } = new DOMMatrix(transform);
      by *= Math.sqrt(Math.abs(a * d - b * c));
    }
    if (scale && scale !== "none") {
      const [x = 1, y = x] = scale.split(" ").map(Number);
      by *= Math.sqrt(Math.abs(x * y));
    }
  }
  return size * by;
}
