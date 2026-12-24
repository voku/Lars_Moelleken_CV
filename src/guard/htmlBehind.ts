import { PARTS, px, type Page } from "./htmlPage";
import { drawnSize, liesBelow } from "./htmlSpace";
import { contrastRatio, parseColor } from "./visibility";

/**
 * Tells whether something that moves or stands still behind a text leaves it readable wherever it is. Only what is
 * known to be harmless counts as that. All else stays open, because a page has too many ways to draw something.
 */

type Color = ReturnType<typeof parseColor>;

/** Contrast that is enough by the usual rules, for ordinary letters and for large ones. */
const GOOD_CONTRAST = 4.5;
const GOOD_CONTRAST_LARGE = 3;
/** Size of large letters, in pixels. */
const LARGE = 24;
/** Below this, nobody sees the letters. */
const LEAST_CONTRAST = 1.5;
/** Things that can show something else than the colour of a box. */
const DRAWN = "img,canvas,video,audio,iframe,frame,object,embed,input,textarea,select,button,progress,meter,hr,math";
/** Parts of a drawing with nothing but their two colours. */
const SHAPE = /^(?:svg|g|a|path|rect|circle|ellipse|polygon|polyline|line)$/;
/** These draw nothing where they stand. */
const SHAPELESS = /^(?:title|desc|metadata|defs|linearGradient|radialGradient|stop|clipPath|mask|style)$/;
const isNone = (value: string | undefined): boolean => !value || value === "none";
/** Changes neither a colour nor the place of anything by much. */
const isSoft = (filter: string): boolean => /^(?:|none|(?:(?:blur\([^)]*\)|drop-shadow\((?:[^()]|\([^)]*\))*\))\s*)+)$/.test(filter);
const colorsIn = (value: string): Color[] => (value.match(/(?:rgb|color|ok|la|lc|h)[\w-]*\([^()]*\)/g) ?? []).map(parseColor);
const isLighter = (one: Color, other: Color): boolean => contrastRatio([one[0], one[1], one[2], 1], [0, 0, 0, 1]) > contrastRatio([other[0], other[1], other[2], 1], [0, 0, 0, 1]);

/** The colours of a box without what is in it, or null if it can show something else. */
function colorsOfBox(style: CSSStyleDeclaration): Color[] | null {
  const { backgroundColor, backgroundImage, backgroundBlendMode, borderImageSource, boxShadow, columnRuleStyle, columnRuleColor, content, filter, backdropFilter, display, listStyleType, listStyleImage } = style;
  const others = style as unknown as Readonly<Record<string, string | undefined>>;
  if (!/^(?:normal(?:, )?)*$/.test(backgroundBlendMode) || !/^(?:none|normal|""|)$/.test(content) || !isSoft(filter) || !isNone(backdropFilter) || display.includes("list-item") && !(listStyleType === "none" && listStyleImage === "none") || backgroundImage.includes("url(") || backgroundImage.includes("image-set(")
    || [borderImageSource, others.webkitBoxReflect, others.rowRuleStyle].some((value) => !isNone(value))) return null;
  const edges = ["border-top", "border-right", "border-bottom", "border-left", "outline"].filter((edge) => px(style.getPropertyValue(`${edge}-width`)) > 0 && style.getPropertyValue(`${edge}-style`) !== "none");
  return [
    parseColor(backgroundColor), ...edges.map((edge) => parseColor(style.getPropertyValue(`${edge}-color`))), ...isNone(columnRuleStyle) ? [] : [parseColor(columnRuleColor)],
    ...colorsIn(`${backgroundImage} ${boxShadow} ${filter}`),
  ];
}

/** True if a box shows nothing of its own, and nothing else than what is behind it. */
export function isEmptyPane(page: Page, element: Element): boolean {
  const looks = [null, ...PARTS].map((part) => page.style(element, part)).filter((style, index) => index === 0 || !/^(?:none|normal)$/.test(style.content));
  return looks.every((style) => style.mixBlendMode === "normal" && isNone(style.filter) && colorsOfBox(style)?.every(([, , , alpha]) => alpha === 0) === true)
    && /^(?:div|section|aside|nav|header|footer|main|article|span|ul|ol)$/.test(element.localName) && !element.shadowRoot && ![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && /\S/.test(node.nodeValue!));
}

/** Knows the colours of what lies behind the texts of a page. `movers` are all things that keep moving. */
export class Behind {
  readonly #view: Window;
  readonly #movers: readonly Element[];
  readonly #colors = new Map<Element, Map<string, readonly Color[] | null>>();
  readonly #answers = new Map<Element, Map<string, boolean>>();

  constructor(view: Window, movers: Iterable<Element>) {
    this.#view = view;
    this.#movers = [...new Set(movers)];
  }

  /** True if the thing lies behind the text, and none of its colours comes near that of the text. `part` is one such as `::before`. Of its own texts, this says nothing. */
  isHarmless(thing: Element, text: Element, part: string | null = null): boolean {
    const known = this.#answers.get(thing) ?? new Map<string, boolean>();
    this.#answers.set(thing, known);
    const key = `${part} ${this.#numberOf(text)}`;
    if (!known.has(key)) known.set(key, liesBelow(thing, text, this.#view, part) && this.#isReadableOn(thing, text, part));
    return known.get(key)!;
  }

  /** True if there are no letters in it. */
  isSilent(thing: Element): boolean {
    return [thing, ...thing.querySelectorAll("*")].every((element) => SHAPELESS.test(element.localName) || ![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && /\S/.test(node.nodeValue!)));
  }

  /** False if the text has the colour of the page itself, so that it can only be read on something else. */
  standsAlone(text: Element): boolean {
    const ground = this.#groundOf(text);
    const inks = this.#inksOf(text);
    return !ground || !inks || inks.some((ink) => contrastRatio(ink, ground) >= LEAST_CONTRAST);
  }

  readonly #numbers = new Map<Element, number>();
  #numberOf(element: Element): number {
    if (!this.#numbers.has(element)) this.#numbers.set(element, this.#numbers.size);
    return this.#numbers.get(element)!;
  }

  #isReadableOn(thing: Element, text: Element, part: string | null): boolean {
    const inks = this.#inksOf(text);
    const colors = this.#colorsOf(thing, part);
    if (!inks || !colors) return false;
    for (const start of [part ? thing : thing.parentElement, text]) {
      for (let outer: Element | null = start; outer; outer = outer.parentElement) {
        const { mixBlendMode, filter, backdropFilter } = this.#view.getComputedStyle(outer);
        if (mixBlendMode !== "normal" || !isSoft(filter) || !isNone(backdropFilter) && outer !== text) return false;
      }
    }
    const least = drawnSize(text, this.#view) >= LARGE ? GOOD_CONTRAST_LARGE : GOOD_CONTRAST;
    // Half transparent, it also shows colours between its own and that of the page. All of them have to be on one side of the text.
    const isFar = (ink: Color, color: Color) => {
      const [r, g, b] = color;
      return contrastRatio(ink, [r, g, b, 1]) >= least && isLighter(color, ink) === contrastRatio([ink[0], ink[1], ink[2], 1], [0, 0, 0, 1]) < 4;
    };
    const blend = this.#view.getComputedStyle(thing, part).mixBlendMode;
    if (blend === "normal") return inks.every((ink) => colors.every((color) => isFar(ink, color)));
    if (blend !== "multiply" && blend !== "screen") return false;
    // Several of them make each other darker or lighter where they meet.
    const ground = this.#groundOf(text);
    const all = this.#movers.map((mover) => (mover === thing ? colors : this.#colorsOf(mover, null)));
    if (!ground || part || all.includes(null)) return false;
    const mix = blend === "multiply" ? (one: number, other: number) => one * other / 255 : (one: number, other: number) => 255 - (255 - one) * (255 - other) / 255;
    const last = all.flatMap((some) => some!).reduce<Color>((sum, color) => [mix(sum[0], color[0]), mix(sum[1], color[1]), mix(sum[2], color[2]), 1], ground);
    return inks.every((ink) => isFar(ink, last));
  }

  /** The colours of the letters, as they are drawn. */
  #inksOf(text: Element): Color[] | null {
    const { webkitTextFillColor, webkitTextStrokeWidth } = this.#view.getComputedStyle(text);
    if (px(webkitTextStrokeWidth) > 0) return null;
    let opacity = 1;
    for (let outer: Element | null = text; outer; outer = outer.parentElement) opacity *= Number(this.#view.getComputedStyle(outer).opacity);
    const fill = parseColor(webkitTextFillColor);
    let inks = [fill];
    if (fill[3] < 0.1) {
      // The letters are cut out of the background.
      let holder: Element | null = text;
      while (holder && !/^text/.test(this.#view.getComputedStyle(holder).backgroundClip)) holder = holder.parentElement;
      const image = holder ? this.#view.getComputedStyle(holder).backgroundImage : "none";
      if (image.includes("url(")) return null;
      inks = colorsIn(image);
    }
    const seen = inks.map(([r, g, b, alpha]): Color => [r, g, b, alpha * opacity]);
    return seen.length > 0 && seen.every(([, , , alpha]) => alpha >= 0.5) ? seen : null;
  }

  /** The colour under a text if nothing else than the boxes around it is there. Null if that is no single colour. */
  #groundOf(text: Element): Color | null {
    for (let outer: Element | null = text; outer; outer = outer.parentElement) {
      const { backgroundColor, backgroundImage, backgroundClip } = this.#view.getComputedStyle(outer);
      if (/text/.test(backgroundClip)) continue;
      const color = parseColor(backgroundColor);
      if (backgroundImage !== "none" || color[3] > 0 && color[3] < 0.99) return null;
      if (color[3] > 0) return color;
    }
    return /dark/.test(this.#view.getComputedStyle(text.ownerDocument.documentElement).colorScheme) ? null : [255, 255, 255, 1];
  }

  #colorsOf(thing: Element, part: string | null): readonly Color[] | null {
    const known = this.#colors.get(thing) ?? new Map<string, readonly Color[] | null>();
    this.#colors.set(thing, known);
    const key = part ?? "";
    if (!known.has(key)) known.set(key, this.#readColors(thing, part)?.filter(([, , , alpha]) => alpha > 0) ?? null);
    return known.get(key)!;
  }

  #readColors(thing: Element, part: string | null): Color[] | null {
    if (part) return colorsOfBox(this.#view.getComputedStyle(thing, part));
    const found: Color[] = [];
    for (const element of [thing, ...thing.querySelectorAll("*")]) {
      const style = this.#view.getComputedStyle(element);
      const parts = PARTS.map((name) => this.#view.getComputedStyle(element, name)).filter(({ content }) => !/^(?:none|normal)$/.test(content));
      const isDrawing = element instanceof (this.#view as unknown as typeof globalThis).SVGElement;
      if (element.matches(DRAWN) || element.shadowRoot || isDrawing && !SHAPE.test(element.localName) && !SHAPELESS.test(element.localName)
        || [...(element === thing ? [] : [style]), ...parts].some(({ mixBlendMode }) => mixBlendMode !== "normal")) return null;
      for (const own of [...[style, ...parts].map(colorsOfBox), isDrawing && SHAPE.test(element.localName) ? this.#paintsOf(style, element) : []]) {
        if (!own) return null;
        found.push(...own);
      }
    }
    return found;
  }

  /** The colours of a shape. */
  #paintsOf(style: CSSStyleDeclaration, shape: Element): Color[] | null {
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
