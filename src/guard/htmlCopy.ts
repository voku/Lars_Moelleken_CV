import { rulesOf } from "./htmlFrame";
import { parseColor } from "./visibility";

/**
 * Copies an opened web page for a picture of it. In a picture, many rules mean something else: links are no links,
 * `:root` is the picture, and questions about the window or the mouse get other answers. So the copy has no rules
 * of the page, only the values the browser has worked out for each element.
 */

const HTML = "http://www.w3.org/1999/xhtml";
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
/** Some of these take no room in a picture, so an empty box stands for each. */
const FOREIGN = "video,audio,iframe,object,embed,canvas";
/** These would do something in a picture, or have rules of the browser for the whole page. */
const PLAIN = /^(?:html|body|head|style|script|link|meta|base|title|frame|frameset)$/;
const LOST_ATTRIBUTE = /^(?:style|class|srcset|sizes|loading|on.*)$/i;

/** Signs that a picture file must not contain. */
export const clean = (text: string): string =>
  text.replace(/[\0-\x08\v\f\x0e-\x1f\ufffe\uffff]/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\ufffd");

/** Boxes in the page have sizes in steps of a 64th pixel. Written down they are rounded, and a word too wide by that breaks the line. */
const exact = (value: string): string => value.replace(/-?[\d.]+(?=px)/g, (size) => String(Math.round(Number(size) * 64) / 64));

type Part = "::before" | "::after" | "::first-letter" | "::first-line" | "::marker" | "::details-content";

/** Values of elements as rules of a style sheet. Elements that look the same share one. */
class Values {
  readonly #names: readonly string[];
  readonly #initial: ReadonlyMap<string, string>;
  readonly #classes = new Map<string, string>();
  readonly #hasLetterRules: boolean;
  readonly #displays: ReadonlyMap<string, ReadonlyMap<Element, string>>;
  readonly #isOld: boolean;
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
  }

  #valueOf(name: string, style: CSSStyleDeclaration, element: Element | null): string {
    if (!SIZES.has(name)) return style.getPropertyValue(name);
    if (element && "computedStyleMap" in element) return String(element.computedStyleMap().get(name) ?? "");
    return exact(style.getPropertyValue(name));
  }

  /** `isShared` is for parts of an icon, which look like the place where the icon is used. */
  #read(element: Element, part: Part | null, isShared = false): string {
    const style = this.view.getComputedStyle(element, part);
    const { color } = style;
    let text = "";
    for (const name of this.#names) {
      if (isShared && TAKEN_OVER.test(name)) continue;
      let value = this.#valueOf(name, style, part ? null : element);
      const line = LINE_WIDTH.exec(name);
      // In old files, a part of a height counts even if nobody said of what.
      if (this.#isOld && !part && /^(?:min-|max-)?height$/.test(name) && value.includes("%")) value = exact(style.getPropertyValue(name));
      const isUsual = line ? style.getPropertyValue(`${line[1]!}style`) === "none"
        // The size "medium" depends on the font.
        : name === "font-size" ? false : LIKE_TEXT.test(name) ? value === color : value === this.#initial.get(name);
      if (!isUsual && value !== "") text += `${name}:${value};`;
    }
    const display = this.#displays.get(part ?? "")?.get(element);
    if (display) text += `display:${display};`;
    const { transform, rotate, scale, perspective, offsetPath } = style;
    if ([transform, rotate, scale, perspective, offsetPath].some((value) => value && value !== "none")) text += `transform-origin:${style.transformOrigin};perspective-origin:${style.perspectiveOrigin};`;
    return text;
  }

  /** Names of the rules for an element and its parts. `more` comes last and wins. */
  classesOf(element: Element, isShared: boolean, more: string): string {
    const text = this.#read(element, null, isShared) + more;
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
      if (!/^(?:none|normal)$/.test(this.view.getComputedStyle(element, part).content)) addPart(part, `all:initial;${this.#read(element, part)}`);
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

  /** Parts that look like their element unless a rule says something else. */
  #differences(element: Element, part: Part): string {
    const [own, other] = [this.view.getComputedStyle(element), this.view.getComputedStyle(element, part)];
    return this.#names.flatMap((name) => {
      const value = other.getPropertyValue(name);
      const isInherited = /^(?:color|font|letter|word|line|text-(?:transform|shadow|align|indent)|white-space|-webkit-text)/.test(name);
      const isUsual = value === own.getPropertyValue(name) || (LIKE_TEXT.test(name) ? value === other.color : !isInherited && value === this.#initial.get(name));
      return isUsual || value === "" || /^(?:display|width|height|(?:min|max)-(?:width|height)|unicode-bidi)$/.test(name) ? [] : [`${name}:${value};`];
    }).join("");
  }

  /** Everything the copy needs of rules: the values, and the fonts of the page. */
  rules(): string {
    const { prefix } = this;
    const isInUse = (rule: CSSRule): boolean => {
      for (let outer = rule.parentRule; outer; outer = outer.parentRule) if (outer instanceof (this.view as unknown as typeof globalThis).CSSMediaRule && !this.view.matchMedia(outer.conditionText).matches) return false;
      return true;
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
  const top = doc.documentElement.getBoundingClientRect().top;
  for (const box of [doc.body, ...doc.body.querySelectorAll("td,th")]) {
    const { borderTopWidth, borderBottomWidth, paddingTop, paddingBottom } = view.getComputedStyle(box);
    const frame = box.getBoundingClientRect();
    const edges = [["Top", box === doc.body ? top : frame.top + Number.parseFloat(borderTopWidth) + Number.parseFloat(paddingTop)],
      ["Bottom", frame.bottom - Number.parseFloat(borderBottomWidth) - Number.parseFloat(paddingBottom)]] as const;
    for (const [side, edge] of box === doc.body ? edges.slice(0, 1) : edges) {
      for (let inner: Element | undefined = box; inner;) {
        const nodes: Node[] = [...inner.childNodes].filter((node) => node.nodeType === Node.ELEMENT_NODE ? (node as Element).getClientRects().length > 0 : /\S/.test(node.nodeValue ?? ""));
        const next = nodes.at(side === "Top" ? 0 : -1);
        inner = next instanceof (view as unknown as typeof globalThis).HTMLElement ? next : undefined;
        if (!inner) break;
        const style = view.getComputedStyle(inner);
        if (!/^(?:block|list-item)$/.test(style.display) || style.float !== "none" || /absolute|fixed/.test(style.position)) break;
        const margin = Number.parseFloat(style[`margin${side}`]);
        const box = inner.getBoundingClientRect();
        const room = Math.max(0, side === "Top" ? box.top - edge : edge - box.bottom);
        if (margin > room + 0.5) found.set(inner, `${found.get(inner) ?? ""}margin-${side.toLowerCase()}:${room}px;`);
        if (Number.parseFloat(style[`padding${side}`]) > 0 || Number.parseFloat(style[`border${side}Width`]) > 0) break;
      }
    }
  }
  return found;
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
  // Something that fades in lies in front of its neighbours, even after it has come to rest.
  const moved = new Set(doc.getAnimations().map(({ effect }) => (effect as KeyframeEffect | null)?.target));

  const margins = squeezedMargins(doc, view);
  const isOld = doc.compatMode === "BackCompat";

  const copyOf = (element: Element, isShared: boolean): Element | null => {
    const isHtml = element.namespaceURI === HTML;
    const style = view.getComputedStyle(element);
    if (isHtml && style.display === "none" && !element.querySelector("svg") && !element.closest("select,datalist")) return null;
    const isForeign = isHtml && element.matches(FOREIGN);
    const isPlain = isHtml && PLAIN.test(element.localName) || isForeign || /[^\w.-]/.test(element.localName);
    const twin = doc.createElementNS(element.namespaceURI, isPlain ? "div" : element.localName);
    for (const { name: key, value, namespaceURI } of element.attributes) {
      if (LOST_ATTRIBUTE.test(key) && !(isShared && key === "style")) continue;
      if (namespaceURI) twin.setAttributeNS(namespaceURI, key, clean(value));
      // Names that only HTML allows would spoil the picture.
      else if (/^(?!xmlns$)[A-Za-z_][\w.-]*$/.test(key)) twin.setAttribute(key, clean(value));
    }
    let more = moved.has(element) ? "isolation:isolate;" : "";
    if (element === doc.documentElement && style.display === "block") more += "display:flow-root;";
    more += margins.get(element) ?? "";
    // In old files, a line is only as high as what stands in it.
    if (isOld && isHtml && /^(?:block|table-cell)$/.test(style.display) && ![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && /\S/.test(node.nodeValue!))) {
      more += "line-height:0;";
      if ([...element.children].every((part) => !/\S/.test(part.textContent!) || !/^(?:inline|contents|ruby)/.test(view.getComputedStyle(part).display))) more += "font-size:0;";
    }
    // Lines across the direction of the page end where the window ends, if nothing else holds them.
    const isAcross = isHtml && element.parentElement !== null && style.writingMode.slice(0, 4) !== view.getComputedStyle(element.parentElement).writingMode.slice(0, 4);
    if ((isAcross || isForeign || element.localName === "img") && /px$/.test(style.width)) more += `width:${exact(style.width)};height:${exact(style.height)};`;
    if (isForeign && style.display === "inline") more += "display:inline-block;";
    if (isHtml && element.localName === "img" && (element as HTMLImageElement).currentSrc) twin.setAttribute("src", (element as HTMLImageElement).currentSrc);
    twin.setAttribute("class", values.classesOf(element, isShared, more));
    twins.set(element, twin as HTMLElement);
    if (isForeign) return twin;
    for (const node of element.childNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const inner = copyOf(node as Element, isShared || /^(?:symbol|defs)$/.test(element.localName) && !isHtml);
        if (inner) twin.append(inner);
      } else if (node.nodeType === Node.TEXT_NODE) {
        const copy = doc.createTextNode(clean((node as Text).data));
        if (!texts.has(node as Text)) {
          twin.append(copy);
          continue;
        }
        // An element inside a sign of a formula would change its place.
        const marker = element.namespaceURI === MATH ? twin : doc.createElement(name);
        marker.append(copy);
        if (marker !== twin) twin.append(marker);
        markers.set(node as Text, marker);
      }
    }
    return twin;
  };
  const root = copyOf(doc.documentElement, false) as HTMLElement;
  return { root, twins, markers, rules: values.rules() };
}
