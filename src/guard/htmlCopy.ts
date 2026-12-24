import { liftedIn } from "./htmlMotion";
import { frameOf, px } from "./htmlPage";
import { rulesOf } from "./htmlSelectors";
import { parseColor } from "./visibility";

/**
 * Copies an opened web page for a picture of it. In a picture, many rules mean something else: links are no links,
 * `:root` is the picture, and questions about the window or the mouse get other answers. So the copy has no rules
 * of the page, only the values the browser has worked out for each element.
 */

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const MATH = "http://www.w3.org/1998/Math/MathML";
/** The same values under a second name, for other directions of writing. */
const LOGICAL = /^(?:(?:min-|max-)?(?:inline|block)-size$|(?:margin|padding|border|inset)-(?:inline|block)|border-(?:start|end)-(?:start|end)|overflow-(?:inline|block)|contain-intrinsic-(?:inline|block))/;
/** Says nothing about how a page looks that stands still. */
const IDLE = /^(?:animation|transition|view-transition|scroll|overscroll|timeline|view-timeline|cursor|caret|orphans|widows|-webkit-user|user-select|pointer-events|touch-action|app-region|resize|transform-origin$|perspective-origin$)/;
/** The browser gives these in pixels, rounded. What was asked for, `auto` or a part of something, fits better. */
const SIZES = new Set([
  "width", "height", "min-width", "min-height", "max-width", "max-height", "top", "right", "bottom", "left", "line-height", "grid-template-columns", "grid-template-rows",
  ...["margin", "padding"].flatMap((name) => ["top", "right", "bottom", "left"].map((side) => `${name}-${side}`)),
]);
/** Without a value of their own, these have the colour of the text. */
const LIKE_TEXT = /^(?:border-\w+|outline|text-decoration|text-emphasis|(?:column|row)-rule|-webkit-text-fill|-webkit-text-stroke)-color$/;
const LINE_WIDTH = /^((?:border-\w+|outline|(?:column|row)-rule)-)width$/;
/** What an icon takes over from the place where it is used. */
const TAKEN_OVER = /^(?:color|fill|stroke|font|letter|word|line|text|visibility|direction|marker|paint-order|clip-rule|-webkit|quotes|cursor|white-space|tab-size|hyphen)/;
/** Of these, the ones that decide whether a shape covers something, each with a value that nobody uses. */
const SHAPE_LOOKS = [["color", "rgb(1, 2, 3)"], ["fill", "rgb(1, 2, 4)"], ["stroke", "rgb(1, 2, 5)"], ["visibility", "collapse"], ["stroke-width", "7.125px"], ["fill-opacity", "0.0125"], ["stroke-opacity", "0.0125"], ["font-size", "7.125px"], ["font-weight", "123"]] as const;
/** Some of these take no room in a picture, so an empty box stands for each. */
const FOREIGN = "video,audio,iframe,object,embed,canvas";
/** These would do something in a picture, or have rules of the browser for the whole page. */
const PLAIN = /^(?:html|body|head|style|script|link|meta|base|title|frame|frameset)$/;
const LOST_ATTRIBUTE = /^(?:style|class|srcset|sizes|loading|on.*)$/i;

/** Values of one more layer for a mask. */
const MASK_LAYER = [
  ["mask-image", "linear-gradient(#0000,#0000)"], ["mask-size", "auto"], ["mask-position", "0 0"], ["mask-repeat", "repeat"],
  ["mask-origin", "border-box"], ["mask-clip", "border-box"], ["mask-composite", "add"], ["mask-mode", "match-source"],
] as const;

/** Signs that a picture file must not contain. */
export const clean = (text: string): string =>
  text.replace(/[\0-\x08\v\f\x0e-\x1f\ufffe\uffff]/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\ufffd");

/** Boxes in the page have sizes in steps of a 64th pixel. Written down they are rounded, and a word too wide by that breaks the line. */
const exact = (value: string): string => value.replace(/-?[\d.]+(?=px)/g, (size) => String(Math.round(Number(size) * 64) / 64));

/** Browsers round a height in pixels, but cut it off after a 64th pixel if it is given in parts of the font. The value of a part of an element does not tell which one it was. */
function ratioOf({ lineHeight, fontSize }: CSSStyleDeclaration): string {
  const percent = px(lineHeight) / px(fontSize) * 100;
  return lineHeight.endsWith("px") && percent > 0 && Math.abs(percent - Math.round(percent)) < 0.001 ? String(Math.round(percent) / 100) : lineHeight;
}

/** An element has these from what is around it if no rule says something else. */
const INHERITED = /^(?:color|font|letter|word|line|text-(?:transform|shadow|align|indent)|white-space|-webkit-text)/;

type Part = "::before" | "::after" | "::first-letter" | "::first-line" | "::marker" | "::details-content";

/** Remembers a value of an element. The answer brings it back, and leaves no trace that a rule could find. */
function keep(element: HTMLElement, name: string): () => void {
  const hadStyle = element.hasAttribute("style");
  const [value, priority] = [element.style.getPropertyValue(name), element.style.getPropertyPriority(name)];
  return () => {
    element.style.setProperty(name, value, priority);
    if (!hadStyle) element.removeAttribute("style");
  };
}

/** Values of elements as rules of a style sheet. Elements that look the same share one. */
class Values {
  readonly #names: readonly string[];
  readonly #initial: ReadonlyMap<string, string>;
  readonly #classes = new Map<string, string>();
  readonly #hasLetterRules: boolean;
  readonly #displays: ReadonlyMap<string, ReadonlyMap<Element, string>>;
  readonly #isOld: boolean;
  readonly #fixedDetails: ReadonlySet<Element>;
  #parts = "";
  #count = 0;

  constructor(private readonly doc: Document, private readonly view: Window, private readonly prefix: string) {
    const outer = doc.createElement("div");
    const probe = doc.createElement("div");
    outer.style.cssText = "all:initial!important;display:block!important";
    probe.style.cssText = "all:initial!important;direction:ltr!important;unicode-bidi:normal!important";
    outer.append(probe);
    doc.documentElement.append(outer);
    const style = view.getComputedStyle(probe);
    this.#names = [...style].filter((name) => !LOGICAL.test(name) && !IDLE.test(name) && !name.startsWith("--"));
    this.#initial = new Map(this.#names.map((name) => [name, this.#valueOf(name, style, probe)]));
    outer.remove();
    this.#hasLetterRules = rulesOf(doc).some((rule) => "selectorText" in rule && /:first-l/i.test(String(rule.selectorText)));
    this.#isOld = doc.compatMode === "BackCompat";
    this.#displays = ownDisplays(doc, view);
    this.#fixedDetails = fixedDetails(doc, view);
  }

  #valueOf(name: string, style: CSSStyleDeclaration, element: Element | null): string {
    if (name === "line-height" && !element) return ratioOf(style);
    if (!SIZES.has(name)) return style.getPropertyValue(name);
    if (element && "computedStyleMap" in element) return String(element.computedStyleMap().get(name) ?? "");
    return exact(style.getPropertyValue(name));
  }

  /** `isShared` is for parts of an icon, which look like the place where the icon is used. */
  #read(element: Element, part: Part | null, isShared = false, isLifted = false): string {
    const style = this.view.getComputedStyle(element, part);
    const { color } = style;
    let text = "";
    for (const name of this.#names) {
      if (isShared && TAKEN_OVER.test(name) || part === "::details-content" && /width|height$/.test(name) && !this.#fixedDetails.has(element)) continue;
      let value = this.#valueOf(name, style, part ? null : element);
      const line = LINE_WIDTH.exec(name);
      // In old files, a part of a height counts even if nobody said of what.
      if (this.#isOld && !part && /^(?:min-|max-)?height$/.test(name) && value.includes("%")) value = exact(style.getPropertyValue(name));
      const isUsual = line ? style.getPropertyValue(`${line[1]!}style`) === "none"
        // The size "medium" depends on the font.
        : name === "font-size" ? false : LIKE_TEXT.test(name) ? value === color : value === this.#initial.get(name);
      if (!isUsual && value !== "") text += `${name}:${value};`;
    }
    if (!part && this.#isClamped(element, style)) text += `display:-webkit-${style.display === "inline-block" ? "inline-" : ""}box;`;
    if (!/^(?:none)?$/.test(style.maskImage) && !style.maskImage.includes('url("#')) {
      // A picture leaves out a mask that covers nothing. One more layer, which hides nothing by itself, brings it back.
      for (const [name, value] of MASK_LAYER) if (style.getPropertyValue(name) !== "") text += `${name}:${value},${style.getPropertyValue(name)};`;
    }
    const display = this.#displays.get(part ?? "")?.get(element);
    if (display) text += `display:${display};`;
    const { transform, rotate, scale, perspective, offsetPath } = style;
    if ([transform, rotate, scale, perspective, offsetPath].some((value) => value && value !== "none")) text += `transform-origin:${style.transformOrigin};perspective-origin:${style.perspectiveOrigin};`;
    // Something that fades in lies in front of its neighbours, even after it has come to rest. So does what can move over to the next page.
    if (isLifted || element.parentElement && !/^(?:none)?$/.test(style.getPropertyValue("view-transition-name"))) text += "isolation:isolate;";
    return text;
  }

  /** The browser calls a box that is cut off after some lines by the name of another kind. Only for the right kind, the old name changes nothing. */
  #isClamped(element: Element, { webkitLineClamp, webkitBoxOrient, display }: CSSStyleDeclaration): boolean {
    if (webkitLineClamp === "none" || webkitBoxOrient !== "vertical" || !/^(?:flow-root|inline-block)$/.test(display) || element.namespaceURI !== HTML) return false;
    const { offsetHeight, scrollHeight } = element as HTMLElement;
    const undo = keep(element as HTMLElement, "display");
    (element as HTMLElement).style.setProperty("display", display === "inline-block" ? "-webkit-inline-box" : "-webkit-box", "important");
    const isSame = (element as HTMLElement).offsetHeight === offsetHeight && element.scrollHeight === scrollHeight;
    undo();
    return isSame;
  }

  /** Names of the rules for an element and its parts. `more` comes last and wins. */
  classesOf(element: Element, isShared: boolean, lifted: ReadonlySet<string> | undefined, more: string): string {
    const text = this.#read(element, null, isShared, lifted?.has("")) + more;
    let name = this.#classes.get(text);
    if (!name) this.#classes.set(text, name = `${this.prefix}${this.#classes.size}`);
    const names = [isShared ? "" : this.prefix, name];
    const addPart = (part: Part, values: string) => {
      names.push(`${this.prefix}p${this.#count}`);
      this.#parts += `.${this.prefix}p${this.#count}${part}{${values}}`;
      this.#count += 1;
    };
    if (element.namespaceURI !== HTML) return names.join(" ").trim();
    for (const part of ["::before", "::after"] as const) {
      if (!/^(?:none|normal)$/.test(this.view.getComputedStyle(element, part).content)) addPart(part, `all:initial;${this.#read(element, part, false, lifted?.has(part))}`);
    }
    const { display } = this.view.getComputedStyle(element);
    if (display.includes("list-item")) addPart("::marker", this.#differences(element, "::marker"));
    if (element.localName === "details") addPart("::details-content", this.#read(element, "::details-content"));
    if (!this.#hasLetterRules || /^(?:inline|contents|flex|grid)$/.test(display)) return names.join(" ");
    for (const part of ["::first-line", "::first-letter"] as const) {
      const values = this.#differences(element, part);
      if (values) addPart(part, values);
    }
    return names.join(" ");
  }

  /** Values that a rule gives to a part of an icon itself, wherever the icon is used. */
  setInside(): ReadonlyMap<Element, string> {
    const found = new Map<Element, string>();
    for (const icon of this.doc.querySelectorAll<SVGElement>("symbol,defs")) {
      if (icon.namespaceURI !== SVG || icon.parentElement?.closest("symbol,defs")) continue;
      const parts = [...icon.querySelectorAll("*")];
      const read = (name: string) => parts.map((part) => this.view.getComputedStyle(part).getPropertyValue(name));
      const values = SHAPE_LOOKS.map(([name]) => read(name));
      const undo = SHAPE_LOOKS.map(([name]) => keep(icon as unknown as HTMLElement, name));
      const add = (part: Element, name: string, value: string) => found.set(part, `${found.get(part) ?? ""}${name}:${value};`);
      for (const [name, sign] of SHAPE_LOOKS) icon.style.setProperty(name, sign, "important");
      for (const [index, [name, sign]] of SHAPE_LOOKS.entries()) {
        for (const [at, value] of read(name).entries()) {
          if (value === sign) continue;
          // It can have the colour that text has where the icon is used.
          add(parts[at]!, name, name !== "color" && value === SHAPE_LOOKS[0][1] ? "currentcolor" : values[index]![at]!);
        }
      }
      for (const back of undo.reverse()) back();
    }
    return found;
  }

  /**
   * What an element takes over from the block around it looks different in the first line if a rule says so. Finds
   * for each element the values that it takes over from a block with such a rule.
   */
  takenOver(): ReadonlyMap<Element, string> {
    const found = new Map<Element, string>();
    if (!this.#hasLetterRules) return found;
    for (const block of this.doc.body.querySelectorAll<HTMLElement>("*")) {
      const names = [...this.#differences(block, "::first-line").matchAll(/([\w-]+):([^;]*);/g)].filter(([, name]) => INHERITED.test(name!));
      if (names.length === 0 || block.namespaceURI !== HTML || block.childElementCount === 0) continue;
      const inside = [...block.querySelectorAll("*")];
      for (const [, name, value] of names) {
        const undo = keep(block, name!);
        const known = inside.map((element) => this.view.getComputedStyle(element).getPropertyValue(name!));
        block.style.setProperty(name!, value!, "important");
        for (const [index, element] of inside.entries()) if (this.view.getComputedStyle(element).getPropertyValue(name!) !== known[index]) found.set(element, `${found.get(element) ?? ""}${name!}:inherit;`);
        undo();
      }
    }
    return found;
  }

  /** Parts that look like their element unless a rule says something else. */
  #differences(element: Element, part: Part): string {
    const [own, other] = [this.view.getComputedStyle(element), this.view.getComputedStyle(element, part)];
    return this.#names.flatMap((name) => {
      const value = name === "line-height" ? ratioOf(other) : other.getPropertyValue(name);
      const isUsual = other.getPropertyValue(name) === own.getPropertyValue(name) || (LIKE_TEXT.test(name) ? value === other.color : !INHERITED.test(name) && value === this.#initial.get(name));
      return isUsual || value === "" || /^(?:display|width|height|(?:min|max)-(?:width|height)|unicode-bidi)$/.test(name) ? [] : [`${name}:${value};`];
    }).join("");
  }

  /** Everything the copy needs of rules: the values, and the fonts of the page. */
  rules(): string {
    const { prefix } = this;
    const { CSSMediaRule, CSSSupportsRule, CSS } = this.view as unknown as typeof globalThis;
    const isInUse = (rule: CSSRule): boolean => {
      for (let outer = rule.parentRule; outer; outer = outer.parentRule) {
        if (outer instanceof CSSMediaRule && !this.view.matchMedia(outer.conditionText).matches || outer instanceof CSSSupportsRule && !CSS.supports(outer.conditionText)) return false;
      }
      return this.view.matchMedia(rule.parentStyleSheet!.media.mediaText).matches;
    };
    const kept = rulesOf(this.doc).filter((rule) => /^CSS(?:FontFace|FontPaletteValues|FontFeatureValues|CounterStyle)Rule$/.test(rule.constructor.name) && isInUse(rule)).map(({ cssText }) => cssText);
    return [
      ...kept,
      // Bars for scrolling are switched off on the page, too. The first colour of a text tells whether the page is dark by itself.
      `.${prefix}{all:initial;direction:ltr;unicode-bidi:normal;scrollbar-width:none;color-scheme:${parseColor(this.#initial.get("color")!)[0] > 128 ? "dark" : "light"}}.${prefix}::before,.${prefix}::after{content:none}`,
      ...[...this.#classes].map(([values, name]) => `.${name}{${values}}`), this.#parts,
    ].join("\n");
  }
}

/**
 * In old files, the first and the last block of the page or of a table cell keep no room to its edge, unless a rule
 * asks for it. Pictures follow the newer rules. Finds these blocks, and the room they have.
 */
function squeezedMargins(doc: Document, view: Window): ReadonlyMap<Element, string> {
  const found = new Map<Element, string>();
  if (doc.compatMode !== "BackCompat") return found;
  const cells = [...doc.body.querySelectorAll<HTMLElement>("td,th")];
  const lookAt = (box: HTMLElement, side: "Top" | "Bottom") => {
    const [padding, border] = [px(view.getComputedStyle(box)[`padding${side}`]), px(view.getComputedStyle(box)[`border${side}Width`])];
    const frame = (box === doc.body && padding + border === 0 ? doc.documentElement : box).getBoundingClientRect();
    const edge = side === "Top" ? frame.top + border + padding : frame.bottom - border - padding;
    for (let inner: Element = box; ;) {
      const nodes: Node[] = [...inner.childNodes].filter((node) => (node.nodeType === Node.ELEMENT_NODE ? (node as Element).getClientRects().length > 0 : /\S/.test(node.nodeValue ?? "")));
      const next = nodes.at(side === "Top" ? 0 : -1);
      if (!(next instanceof (view as unknown as typeof globalThis).HTMLElement)) return;
      inner = next;
      const style = view.getComputedStyle(inner);
      if (!/^(?:block|list-item|flex|grid|table|flow-root)$/.test(style.display) || style.float !== "none" || /absolute|fixed/.test(style.position)) return;
      const { top, bottom } = inner.getBoundingClientRect();
      const room = Math.max(0, side === "Top" ? top - edge : edge - bottom);
      if (px(style[`margin${side}`]) > room + 0.5) found.set(inner, `${found.get(inner) ?? ""}margin-${side.toLowerCase()}:${room}px;`);
      if (px(style[`padding${side}`]) > 0 || px(style[`border${side}Width`]) > 0 || !/^(?:block|list-item)$/.test(style.display)) return;
    }
  };
  lookAt(doc.body, "Top");
  // In a cell with room to spare, the room on the other side says nothing.
  const places = cells.map(({ style }) => [style.getPropertyValue("vertical-align"), style.getPropertyPriority("vertical-align")] as const);
  for (const side of ["Top", "Bottom"] as const) {
    for (const { style } of cells) style.setProperty("vertical-align", side.toLowerCase(), "important");
    for (const cell of cells) lookAt(cell, side);
  }
  for (const [index, { style }] of cells.entries()) style.setProperty("vertical-align", ...places[index]!);
  return found;
}

/** The content of a `<details>` is as large as what is in it. Finds those for which a rule says something else. */
function fixedDetails(doc: Document, view: Window): ReadonlySet<Element> {
  const all = [...doc.querySelectorAll("details")];
  const measure = () => all.map((element) => {
    const { width, height } = view.getComputedStyle(element, "::details-content");
    return `${width} ${height}`;
  });
  const before = measure();
  const sheet = doc.createElement("style");
  sheet.textContent = "@layer{::details-content{width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important}}";
  doc.head.prepend(sheet);
  const after = measure();
  sheet.remove();
  return new Set(all.filter((_, index) => before[index] !== after[index]));
}

/** The browser calls everything block that is taken out of its line. Without a place of its own, it still stands where it was in the line. */
function ownDisplays(doc: Document, view: Window): ReadonlyMap<string, ReadonlyMap<Element, string>> {
  const parts = ["", "::before", "::after"] as const;
  const loose = parts.map((part) => [part, [...doc.querySelectorAll("body *")].filter((element) => /absolute|fixed/.test(view.getComputedStyle(element, part || null).position))] as const);
  const sheet = doc.createElement("style");
  sheet.textContent = "@layer{*,*::before,*::after{position:static!important;float:none!important}}";
  doc.head.prepend(sheet);
  const found = new Map(loose.map(([part, elements]) => [part, new Map(elements.map((element) => [element, view.getComputedStyle(element, part || null).display] as const).filter(([, display]) => display.startsWith("inline")))]));
  sheet.remove();
  return found;
}

/** Class of a marker that is a piece of a line. */
export const LINE_MARKER = "line";

export interface PageCopy {
  readonly root: HTMLElement;
  /** Elements that take up no room have none. */
  readonly twins: ReadonlyMap<Element, HTMLElement>;
  /** The element around the copy of each text. It looks like what is around it, and has a name no page has. */
  readonly markers: ReadonlyMap<Text, Element>;
  readonly rules: string;
}

export function copyPage(doc: Document, view: Window, texts: ReadonlySet<Text>, name: string): PageCopy {
  const values = new Values(doc, view, name);
  const twins = new Map<Element, HTMLElement>();
  const markers = new Map<Text, Element>();
  const lifted = liftedIn(doc);
  const takenOver = values.takenOver();
  const setInside = values.setInside();
  const margins = squeezedMargins(doc, view);
  const isOld = doc.compatMode === "BackCompat";
  const range = doc.createRange();
  /** Gives its line a height. A space between two words or buttons does that, too. */
  const isFilled = (node: Node): boolean => {
    if (node.nodeType !== Node.TEXT_NODE) return (node as Element).localName === "br";
    range.selectNodeContents(node);
    return [...range.getClientRects()].some(({ width }) => width > 0);
  };

  /** The end of a line gives it a height only if nothing else stands in it. One that goes on below a box beside it does not. */
  const isEmptyLine = (node: Node): boolean => {
    if ((node as Element).localName !== "br" || view.getComputedStyle(node as Element).clear !== "none") return false;
    let before = node.previousSibling;
    while (before && !isFilled(before) && (before.nodeType !== Node.ELEMENT_NODE || (before as Element).getClientRects().length === 0)) before = before.previousSibling;
    return !before || before.nodeType === Node.ELEMENT_NODE && ((before as Element).localName === "br" || !/^(?:inline|contents|ruby)/.test(view.getComputedStyle(before as Element).display));
  };

  /** Gives the text in it a line of the height it has in the page. */
  const lineMarker = ({ lineHeight }: CSSStyleDeclaration): HTMLElement => {
    const marker = doc.createElement(name);
    marker.setAttribute("class", LINE_MARKER);
    marker.style.setProperty("line-height", lineHeight, "important");
    return marker;
  };

  const copyOf = (element: Element, isShared: boolean): Element | null => {
    const isHtml = element.namespaceURI === HTML;
    const style = view.getComputedStyle(element);
    if (isHtml && style.display === "none" && !element.querySelector("svg") && !element.closest("select,datalist")) {
      // A drawing finds its parts by name, and takes the first one it finds.
      const names = [element, ...element.querySelectorAll("[id]")].filter(({ id }) => id !== "");
      if (names.length === 0) return null;
      const rest = doc.createElementNS(HTML, "div");
      rest.setAttribute("style", "display:none");
      for (const { id } of names) rest.append(Object.assign(doc.createElementNS(HTML, "div"), { id: clean(id) }));
      return rest;
    }
    const isForeign = isHtml && element.matches(FOREIGN);
    const isPlain = isHtml && PLAIN.test(element.localName) || isForeign || /[^\w.-]/.test(element.localName);
    const twin = doc.createElementNS(element.namespaceURI, isPlain ? "div" : element.localName);
    // Its rules have done their work. In the picture they could find something else.
    if (!isHtml && /^(?:style|script)$/.test(element.localName)) return null;
    for (const { name: key, value, namespaceURI } of element.attributes) {
      if (LOST_ATTRIBUTE.test(key) && !(isShared && key === "style")) continue;
      if (namespaceURI) twin.setAttributeNS(namespaceURI, key, clean(value));
      // Names that only HTML allows would spoil the picture.
      else if (/^(?!xmlns$)[A-Za-z_][\w.-]*$/.test(key)) twin.setAttribute(key, clean(value));
    }
    let more = "";
    if (element === doc.documentElement && style.display === "block") more += "display:flow-root;";
    more += `${margins.get(element) ?? ""}${takenOver.get(element) ?? ""}${isShared ? setInside.get(element) ?? "" : ""}`;
    const isBlock = isHtml && /^(?:block|table-cell)$/.test(style.display);
    if (isOld && isBlock) {
      // In old files, a line is only as high as what stands in it.
      more += "line-height:0;";
      if (![...element.childNodes].some(isFilled) && [...element.children].every((part) => !/\S/.test(part.textContent!) || !/^(?:inline|contents|ruby)/.test(view.getComputedStyle(part).display))) more += "font-size:0;";
      if (element === doc.body) more += `min-height:${element.getBoundingClientRect().height - frameOf(style, "height")}px;`;
    }
    // The same goes for a piece of a line that has no text of its own.
    if (isOld && isHtml && style.display === "inline" && ![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && isFilled(node))) more += "line-height:0;";
    // Lines across the direction of the page end where the window ends, if nothing else holds them.
    const isAcross = isHtml && element.parentElement !== null && style.writingMode.slice(0, 4) !== view.getComputedStyle(element.parentElement).writingMode.slice(0, 4);
    if ((isAcross || isForeign || element.localName === "img") && /px$/.test(style.width)) more += `width:${exact(style.width)};height:${exact(style.height)};`;
    if (isForeign && style.display === "inline") more += "display:inline-block;";
    if (isHtml && element.localName === "img" && (element as HTMLImageElement).currentSrc) twin.setAttribute("src", (element as HTMLImageElement).currentSrc);
    twin.setAttribute("class", values.classesOf(element, isShared, lifted.get(element), more));
    twins.set(element, twin as HTMLElement);
    if (isForeign) return twin;
    for (const node of element.childNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const inner = copyOf(node as Element, isShared || /^(?:symbol|defs)$/.test(element.localName) && !isHtml);
        if (inner && isOld && isBlock && isEmptyLine(node)) {
          const line = lineMarker(style);
          line.append(inner);
          twin.append(line);
        } else if (inner) twin.append(inner);
      } else if (node.nodeType === Node.TEXT_NODE) {
        const copy = doc.createTextNode(clean((node as Text).data));
        const isRead = texts.has(node as Text);
        if (!isRead && !(isOld && isBlock && isFilled(node))) {
          twin.append(copy);
          continue;
        }
        // An element inside a sign of a formula would change its place.
        const marker = element.namespaceURI === MATH ? twin : element.namespaceURI === SVG ? doc.createElementNS(SVG, "tspan") : isOld && isBlock ? lineMarker(style) : doc.createElement(name);
        marker.append(copy);
        if (marker !== twin) twin.append(marker);
        if (isRead) markers.set(node as Text, marker);
      }
    }
    return twin;
  };
  const root = copyOf(doc.documentElement, false) as HTMLElement;
  return { root, twins, markers, rules: values.rules() };
}
