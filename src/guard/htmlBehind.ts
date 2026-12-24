import { colorsIn, layersOf, partBox, PARTS, px, type Page } from "./htmlPage";
import { rulesOf } from "./htmlSelectors";
import { liesBelow } from "./htmlSpace";
import { MIN_CONTRAST, overlapShare, type Box } from "./ink";
import { contrastRatio, parseColor } from "./visibility";

/**
 * Tells whether something that moves or stands still behind a text leaves it readable wherever it is. Only what is
 * known to be harmless counts as that. All else stays open, because a page has too many ways to draw something.
 */

type Color = ReturnType<typeof parseColor>;

/** With this contrast, letters of any size can be read well. */
const GOOD_CONTRAST = 3;
/** Grounds of a text that are looked at. More of them are possible only on purpose. */
const MAX_GROUNDS = 64;
/** Things that can show something else than the colour of a box. */
const DRAWN = "img,canvas,video,audio,iframe,frame,object,embed,input,textarea,select,button,progress,meter,hr,math";
/** Parts of a drawing with nothing but their two colours. */
const SHAPE = /^(?:svg|g|a|path|rect|circle|ellipse|polygon|polyline|line)$/;
/** These draw nothing where they stand. */
const SHAPELESS = /^(?:title|desc|metadata|defs|linearGradient|radialGradient|stop|clipPath|mask|style|animate|animateTransform|animateMotion|mpath|set)$/;
const isNone = (value: string | undefined): boolean => !value || value === "none";
/** Changes neither a colour nor the place of anything by much. */
const isSoft = (filter: string): boolean => /^(?:|none|(?:(?:blur\([^)]*\)|drop-shadow\((?:[^()]|\([^)]*\))*\))\s*)+)$/.test(filter);
/** Between two colours, such a gradient passes others that nobody has named. */
const isRound = (image: string): boolean => /\bin (?:hsl|hwb|lch|oklch)\b/.test(image);
const mix = (below: Color, above: Color, alpha: number): Color => [0, 1, 2].map((at) => below[at]! * (1 - alpha) + above[at]! * alpha).concat(1) as unknown as Color;
const isLighter = (one: Color, other: Color): boolean => contrastRatio([one[0], one[1], one[2], 1], [0, 0, 0, 1]) > contrastRatio([other[0], other[1], other[2], 1], [0, 0, 0, 1]);

/** What a box draws one over the other, without what is in it. Each entry holds the colours it can have at one place. Null if the box can show something else. */
function paintsOfBox(style: CSSStyleDeclaration): Color[][] | null {
  const { backgroundColor, backgroundImage, backgroundBlendMode, borderImageSource, boxShadow, columnRuleStyle, columnRuleColor, content, filter, backdropFilter, display, listStyleType, listStyleImage } = style;
  const others = style as unknown as Readonly<Record<string, string | undefined>>;
  if (!/^(?:normal(?:, )?)*$/.test(backgroundBlendMode) || !/^(?:none|normal|""|)$/.test(content) || !isSoft(filter) || !isNone(backdropFilter) || display.includes("list-item") && !(listStyleType === "none" && listStyleImage === "none") || backgroundImage.includes("url(") || backgroundImage.includes("image-set(")
    || isRound(backgroundImage) || [borderImageSource, others.webkitBoxReflect, others.rowRuleStyle].some((value) => !isNone(value))) return null;
  const edges = ["border-top", "border-right", "border-bottom", "border-left", "outline"].filter((edge) => px(style.getPropertyValue(`${edge}-width`)) > 0 && style.getPropertyValue(`${edge}-style`) !== "none");
  return [
    [parseColor(backgroundColor)], edges.map((edge) => parseColor(style.getPropertyValue(`${edge}-color`))), isNone(columnRuleStyle) ? [] : [parseColor(columnRuleColor)],
    ...[...layersOf(backgroundImage), ...layersOf(boxShadow), filter].map(colorsIn),
  ].map((colors) => colors.filter(([, , , alpha]) => alpha > 0)).filter((colors) => colors.length > 0);
}

/** True if a box shows nothing of its own, and nothing else than what is behind it. */
export function isEmptyPane(page: Page, element: Element): boolean {
  const looks = [null, ...PARTS].map((part) => page.style(element, part)).filter((style, index) => index === 0 || !/^(?:none|normal)$/.test(style.content));
  return looks.every((style) => style.mixBlendMode === "normal" && isNone(style.filter) && paintsOfBox(style)?.length === 0)
    && /^(?:div|section|aside|nav|header|footer|main|article|span|ul|ol)$/.test(element.localName) && !element.shadowRoot && ![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && /\S/.test(node.nodeValue!));
}

/** It goes on for longer than anybody looks, or follows the scrolling. */
const isLong = ({ effect }: Animation): boolean => !(Number(effect?.getComputedTiming().endTime) <= 30_000);

/** Tells whether a box leaves what is in it as it is, and whether it lets nothing through itself. */
function kindOf(element: Element, view: Window) {
  const style = view.getComputedStyle(element);
  const { position, opacity, mixBlendMode, filter, clipPath, maskImage, transform, rotate, visibility, display, backgroundColor, backgroundClip } = style;
  const others = style as unknown as Readonly<Record<string, string | undefined>>;
  return {
    isPlain: Number(opacity) === 1 && mixBlendMode === "normal" && [filter, clipPath, maskImage, rotate, others.webkitMaskBoxImageSource].every(isNone)
      && (transform === "none" || /^matrix\([\d.]+, 0, 0, [\d.]+,/.test(transform)) && !element.getAnimations().some(isLong),
    isCard: visibility === "visible" && /^(?:border-box(?:, )?)+$/.test(backgroundClip) && !/^table-(?!cell)|contents/.test(display) && parseColor(backgroundColor)[3] === 1,
    isOut: /absolute|fixed/.test(position),
  };
}

/** True if the place is in the box, and not in one of its round corners. */
function holds(card: Element, { left, top, right, bottom }: Box, view: Window): boolean {
  const style = view.getComputedStyle(card);
  const corners = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomLeftRadius, style.borderBottomRightRadius].join(" ").split(" ");
  return [...card.getClientRects()].some((box) => {
    const [across, down] = [box.width, box.height].map((size) => Math.max(...corners.map((corner) => (corner.endsWith("%") ? px(corner) / 100 * size : px(corner))))) as [number, number];
    // Where the corners would meet, browsers make both smaller.
    const by = Math.min(1, box.width / 2 / Math.max(across, 0.1), box.height / 2 / Math.max(down, 0.1));
    const isInside = (x: number, y: number) => left >= box.left + x && right <= box.right - x && top >= box.top + y && bottom <= box.bottom - y;
    return isInside(across * by, 0) || isInside(0, down * by);
  });
}

/** Knows the colours of what lies behind the texts of a page. `movers` are all things that keep moving. */
export class Behind {
  readonly #view: Window;
  readonly #movers: readonly Element[];
  readonly #paints = new Map<Element, Map<string, readonly (readonly Color[])[] | null>>();
  readonly #answers = new Map<Element, Map<string, boolean>>();
  readonly #silent = new Map<Element, boolean>();
  readonly #kinds = new Map<Element, ReturnType<typeof kindOf>>();
  readonly #densities = new Map<Element, number>();
  #panes: readonly { readonly element: Element; readonly box: Box; readonly colors: readonly Color[] | null }[] | null = null;
  #mixers: readonly { readonly element: Element; readonly box: Box }[] | null = null;
  /** Parts of a text that rules of the page give a look of their own. */
  readonly #textParts: readonly ("::first-line" | "::first-letter")[];

  constructor(view: Window, movers: Iterable<Element>) {
    this.#view = view;
    this.#movers = [...new Set(movers)];
    const selectors = rulesOf(view.document).map((rule) => ("selectorText" in rule ? String(rule.selectorText) : "")).join();
    this.#textParts = (["::first-line", "::first-letter"] as const).filter((part) => selectors.includes(part.slice(1)));
  }

  /**
   * True if the thing lies behind the text, and none of its colours comes near that of the text, or something else
   * covers it at this place. `part` is one such as `::before`. Of its own texts, this says nothing.
   */
  isHarmless(thing: Element, text: Element, place: Box, part: string | null = null): boolean {
    const known = this.#answers.get(thing) ?? new Map<string, boolean>();
    this.#answers.set(thing, known);
    const key = `${part} ${this.#numberOf(text)}`;
    if (!known.has(key)) known.set(key, liesBelow(thing, text, this.#view, part) && this.#isReadableOn(thing, text, part));
    return known.get(key)! && !this.#isMixed(thing, text, place) || this.#cardsOf(text, thing).some((card) => holds(card, place, this.#view) && liesBelow(thing, card, this.#view, part));
  }

  /** The boxes around a text, but not around the thing, that nothing shows through, such as a button. The text goes wherever they go. */
  #cardsOf(text: Element, thing: Element): readonly Element[] {
    const found: Element[] = [];
    let isOpen = false;
    for (let outer: Element | null = text; outer && !outer.contains(thing); outer = outer.parentElement) {
      if (!this.#kinds.has(outer)) this.#kinds.set(outer, kindOf(outer, this.#view));
      const { isPlain, isCard, isOut } = this.#kinds.get(outer)!;
      // Something around a box can let through what is behind it.
      if (!isPlain) found.length = 0;
      else if (isCard && !isOpen) found.push(outer);
      // Taken out of the box, the text could still show where the box is cut off.
      isOpen ||= isOut;
    }
    return found;
  }

  /** True if there are no letters in it. */
  isSilent(thing: Element): boolean {
    if (!this.#silent.has(thing)) this.#silent.set(thing, [thing, ...thing.querySelectorAll("*")].every((element) => SHAPELESS.test(element.localName) || ![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && /\S/.test(node.nodeValue!))));
    return this.#silent.get(thing)!;
  }

  /** False if the text has the colour of what stands still behind it, so that it can only be read on something else. */
  standsAlone(text: Element, place: Box): boolean {
    const [grounds, inks] = [this.#groundsOf(text), this.#inksOf(text)];
    if (!inks) return true;
    const isSeen = (ground: Color) => inks.every((some) => some.some((ink) => contrastRatio(ink, ground) >= MIN_CONTRAST));
    return grounds?.every(isSeen) === true && this.#panesAt(text, place).every((colors) => colors?.every(isSeen));
  }

  /** The colours of each thing at the place of a text that is no box around it, but can lie behind it all the same. Null for a picture. */
  #panesAt(text: Element, place: Box): (readonly Color[] | null)[] {
    this.#panes ??= [...this.#view.document.body.querySelectorAll("*")].flatMap((element) => {
      const { backgroundColor, backgroundImage, visibility } = this.#view.getComputedStyle(element);
      const colors = [parseColor(backgroundColor), ...colorsIn(backgroundImage)].filter(([, , , alpha]) => alpha >= 0.5);
      const isPicture = element.matches("img,svg,video,canvas,iframe,object,embed") || backgroundImage.includes("url(");
      if (visibility !== "visible" || !isPicture && colors.length === 0 || this.#movers.some((mover) => mover.contains(element))) return [];
      return [{ element, box: element.getBoundingClientRect(), colors: isPicture ? null : colors }];
    });
    return this.#panes.filter(({ element, box }) => !element.contains(text) && !text.contains(element) && overlapShare(place, box) >= 0.5).map(({ colors }) => colors);
  }

  /** True if all texts in a box can be told from the box as it looks now, wherever the pictures behind it are. */
  isReadableIn(holder: Element): boolean {
    const texts = new Set<Element>();
    const walker = holder.ownerDocument.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (/\S/.test(walker.currentNode.nodeValue!)) texts.add(walker.currentNode.parentElement!);
    return [...texts].every((text) => {
      const [inks, grounds] = [this.#inksOf(text)?.flat(), this.#groundsOf(text)];
      const range = text.ownerDocument.createRange();
      range.selectNodeContents(text);
      const panes = [...range.getClientRects()].flatMap((line) => this.#panesAt(text, line));
      if (!inks || !grounds || panes.includes(null)) return false;
      return inks.every((ink) => [...grounds, ...panes.flatMap((colors) => colors!)].every((ground) => contrastRatio(ink, ground) >= MIN_CONTRAST));
    });
  }

  /** True if the text can be read on every colour of a gradient that moves against the box it belongs to. */
  isReadableOnImage(holder: Element, text: Element): boolean {
    const { backgroundImage } = this.#view.getComputedStyle(holder);
    const inks = this.#inksOf(text)?.flat();
    const colors = colorsIn(backgroundImage);
    return inks !== undefined && this.#isClear(null, text) && !backgroundImage.includes("url(") && !isRound(backgroundImage) && colors.length > 0
      && inks.every((ink) => colors.every((color) => color[3] === 1 && contrastRatio(ink, color) >= GOOD_CONTRAST));
  }

  /** Something that stands still between the two can make other colours of those behind it. */
  #isMixed(thing: Element, text: Element, place: Box): boolean {
    this.#mixers ??= [...this.#view.document.body.querySelectorAll("*")].flatMap((element) => [null, ...PARTS].flatMap((part) => {
      const { mixBlendMode, content } = this.#view.getComputedStyle(element, part);
      if (mixBlendMode === "normal" || part && /^(?:none|normal)$/.test(content)) return [];
      return [{ element, box: (part ? partBox(this.#view, element, part) : null) ?? element.getBoundingClientRect() }];
    }));
    return this.#mixers.some(({ element, box }) => !element.contains(text) && !thing.contains(element) && !this.#movers.some((mover) => mover.contains(element)) && overlapShare(place, box) > 0);
  }

  readonly #numbers = new Map<Element, number>();
  #numberOf(element: Element): number {
    if (!this.#numbers.has(element)) this.#numbers.set(element, this.#numbers.size);
    return this.#numbers.get(element)!;
  }

  /** True if nothing around the thing or the text changes the colours of what is in it. */
  #isClear(thing: Element | null, text: Element): boolean {
    for (const start of [thing, text]) {
      for (let outer = start; outer; outer = outer.parentElement) {
        const { mixBlendMode, filter, backdropFilter } = this.#view.getComputedStyle(outer);
        if (mixBlendMode !== "normal" || !isSoft(filter) || !isNone(backdropFilter) && outer !== text) return false;
      }
    }
    return true;
  }

  /** How much of what is behind it a thing covers at most, from 0 to 1. */
  #densityOf(thing: Element, part: string | null = null): number {
    if (part) return this.#readDensity(thing, part);
    if (!this.#densities.has(thing)) this.#densities.set(thing, this.#readDensity(thing, null));
    return this.#densities.get(thing)!;
  }

  #readDensity(thing: Element, part: string | null): number {
    const all = this.#paintsOf(thing, part)?.reduce((sum, colors) => sum + Math.max(...colors.map(([, , , alpha]) => alpha)), 0) ?? 1;
    let opacity = part ? Number(this.#view.getComputedStyle(thing, part).opacity) : 1;
    const isFading = (element: Element) => element.getAnimations({ subtree: element === thing }).some(({ effect }) => (effect as KeyframeEffect).getKeyframes().some((step) => "opacity" in step));
    for (let outer: Element | null = thing; outer; outer = outer.parentElement) {
      if (isFading(outer)) return Math.min(1, all);
      opacity *= Number(this.#view.getComputedStyle(outer).opacity);
    }
    return Math.min(1, all * opacity);
  }

  #isReadableOn(thing: Element, text: Element, part: string | null): boolean {
    const inks = this.#inksOf(text)?.flat();
    const colors = this.#paintsOf(thing, part)?.flat();
    if (!inks || !colors || !this.#isClear(part ? thing : thing.parentElement, text)) return false;
    // Half transparent, it also shows colours between its own and that of the page. All of them have to be on one side of the text.
    const isFar = (ink: Color, color: Color) => {
      const [r, g, b] = color;
      return contrastRatio(ink, [r, g, b, 1]) >= GOOD_CONTRAST && isLighter(color, ink) === contrastRatio([ink[0], ink[1], ink[2], 1], [0, 0, 0, 1]) < 4;
    };
    const grounds = this.#groundsOf(text);
    const blend = this.#view.getComputedStyle(thing, part).mixBlendMode;
    if (blend === "normal") {
      if (inks.every((ink) => colors.every((color) => isFar(ink, color)))) return true;
      const density = this.#movers.reduce((sum, mover) => (sum < 1 && mover !== thing ? Math.min(1, sum + this.#densityOf(mover)) : sum), this.#densityOf(thing, part));
      return density < 1 && grounds !== null && inks.every((ink) => grounds.every((ground) => isFar(ink, ground) && colors.every((color) => isFar(ink, mix(ground, color, density)))));
    }
    if (blend !== "multiply" && blend !== "screen") return false;
    // Several of them make each other darker or lighter where they meet.
    const all = this.#movers.map((mover) => ({ colors: mover === thing ? colors : this.#paintsOf(mover, null)?.flat(), density: this.#densityOf(mover) }));
    if (!grounds || part || all.some((other) => !other.colors)) return false;
    const blended = blend === "multiply" ? (one: number, other: number) => one * other / 255 : (one: number, other: number) => 255 - (255 - one) * (255 - other) / 255;
    return grounds.every((ground) => {
      const last = all.reduce<Color>((sum, other) => other.colors!.reduce<Color>((below, color) => mix(below, [blended(below[0], color[0]), blended(below[1], color[1]), blended(below[2], color[2]), 1], other.density), sum), ground);
      return inks.every((ink) => isFar(ink, last));
    });
  }

  /** The colours of the letters, as they are drawn. A list for each part of the text that can have its own. */
  #inksOf(text: Element): Color[][] | null {
    const looks = [this.#view.getComputedStyle(text)];
    // The first line of a box is also that of the boxes in it.
    for (let outer: Element | null = text; outer; outer = outer.parentElement) {
      const own = this.#view.getComputedStyle(outer);
      looks.push(...this.#textParts.map((part) => this.#view.getComputedStyle(outer!, part)).filter((style) => style.webkitTextFillColor !== own.webkitTextFillColor || style.webkitTextStrokeWidth !== own.webkitTextStrokeWidth));
    }
    const found = looks.map((style) => this.#inkOf(style, text));
    return found.includes(null) ? null : found as Color[][];
  }

  #inkOf(style: CSSStyleDeclaration, text: Element): Color[] | null {
    const isDrawn = text instanceof (this.#view as unknown as typeof globalThis).SVGElement;
    if (isDrawn ? !isNone(style.stroke) || /url|none/.test(style.fill) : px(style.webkitTextStrokeWidth) > 0) return null;
    let opacity = 1;
    for (let outer: Element | null = text; outer; outer = outer.parentElement) opacity *= Number(this.#view.getComputedStyle(outer).opacity);
    const fill = parseColor(isDrawn ? style.fill : style.webkitTextFillColor);
    let inks = [fill];
    if (fill[3] < 0.1 && !isDrawn) {
      // The letters are cut out of the background.
      let holder: Element | null = text;
      while (holder && !/^text/.test(this.#view.getComputedStyle(holder).backgroundClip)) holder = holder.parentElement;
      const image = holder ? this.#view.getComputedStyle(holder).backgroundImage : "none";
      if (image.includes("url(") || isRound(image)) return null;
      inks = colorsIn(image);
    }
    const seen = inks.map(([r, g, b, alpha]): Color => [r, g, b, alpha * opacity]);
    return seen.length > 0 && seen.every(([, , , alpha]) => alpha >= 0.5) ? seen : null;
  }

  /** The colours that can be under a text if nothing else than the boxes around it is there. Null if nobody can tell. */
  #groundsOf(text: Element): Color[] | null {
    /** What each box adds, from the text outwards. */
    const layers: Color[][] = [];
    let base: Color[] | null = null;
    for (let outer: Element | null = text; outer && !base; outer = outer.parentElement) {
      const { backgroundColor, backgroundImage, backgroundClip, backgroundSize, backgroundRepeat, backgroundPosition } = this.#view.getComputedStyle(outer);
      if (/text/.test(backgroundClip)) continue;
      if (backgroundImage.includes("url(") || backgroundImage.includes("image-set(") || isRound(backgroundImage)) return null;
      // One picture beside the other, or a single one at least as large as the box.
      const isWhole = /^(?:repeat(?:, )?)+$/.test(backgroundRepeat) || /^(?:(?:auto|cover|\d{3,}% \d{3,}%)(?:, )?)+$/.test(backgroundSize) && /^(?:[\d.]+% [\d.]+%(?:, )?)+$/.test(backgroundPosition);
      const pictures = layersOf(backgroundImage).map(colorsIn).filter((colors) => colors.length > 0).map((colors): Color[] => (isWhole ? colors : [...colors, [0, 0, 0, 0]]));
      for (const colors of [...pictures, [parseColor(backgroundColor)]]) {
        if (base || colors.every(([, , , alpha]) => alpha === 0)) continue;
        if (colors.every(([, , , alpha]) => alpha > 0.99)) base = colors;
        else layers.push(colors);
      }
    }
    if (!base) {
      if (/dark/.test(this.#view.getComputedStyle(text.ownerDocument.documentElement).colorScheme)) return null;
      base = [[255, 255, 255, 1]];
    }
    let grounds = base;
    for (const colors of layers.reverse()) {
      if (grounds.length * colors.length > MAX_GROUNDS) return null;
      grounds = grounds.flatMap((ground) => colors.map((color) => mix(ground, color, color[3])));
    }
    return grounds;
  }

  #paintsOf(thing: Element, part: string | null): readonly (readonly Color[])[] | null {
    const known = this.#paints.get(thing) ?? new Map<string, readonly (readonly Color[])[] | null>();
    this.#paints.set(thing, known);
    const key = part ?? "";
    if (!known.has(key)) known.set(key, this.#readPaints(thing, part));
    return known.get(key)!;
  }

  #readPaints(thing: Element, part: string | null): Color[][] | null {
    if (part) return paintsOfBox(this.#view.getComputedStyle(thing, part));
    const found: Color[][] = [];
    for (const element of [thing, ...thing.querySelectorAll("*")]) {
      const style = this.#view.getComputedStyle(element);
      const parts = PARTS.map((name) => this.#view.getComputedStyle(element, name)).filter(({ content }) => !/^(?:none|normal)$/.test(content));
      const isDrawing = element instanceof (this.#view as unknown as typeof globalThis).SVGElement;
      if (element.matches(DRAWN) || element.shadowRoot || isDrawing && !SHAPE.test(element.localName) && !SHAPELESS.test(element.localName)
        || [...(element === thing ? [] : [style]), ...parts].some(({ mixBlendMode }) => mixBlendMode !== "normal")) return null;
      const shape = isDrawing && SHAPE.test(element.localName) ? this.#colorsOfShape(style, element) : [];
      if (!shape) return null;
      if (shape.length > 0) found.push(shape);
      for (const own of [style, ...parts].map(paintsOfBox)) {
        if (!own) return null;
        found.push(...own);
      }
    }
    return found;
  }

  /** The colours of a shape. */
  #colorsOfShape(style: CSSStyleDeclaration, shape: Element): Color[] | null {
    if (/^(?:svg|g|a)$/.test(shape.localName)) return [];
    if ([style.markerStart, style.markerMid, style.markerEnd].some((value) => !isNone(value))) return null;
    const found: Color[] = [];
    for (const paint of [style.fill, style.stroke]) {
      const [, name] = /^url\("#([^"]+)"\)/.exec(paint) ?? [];
      if (!paint.includes("url(")) {
        if (paint !== "none") found.push(parseColor(paint));
        continue;
      }
      const source = name === undefined ? null : shape.ownerDocument.getElementById(name);
      if (!source || !/^(?:linear|radial)Gradient$/.test(source.localName) || source.hasAttribute("href") || source.hasAttribute("xlink:href")) return null;
      found.push(...[...source.querySelectorAll("stop")].map((stop) => parseColor(this.#view.getComputedStyle(stop).stopColor)));
    }
    return found;
  }
}
