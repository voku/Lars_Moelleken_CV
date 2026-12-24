import { compareRules, fixSizes, type Difference } from "./htmlRules";
import { MAX_RIGHT, passesOn, WINDOW, windowOf } from "./htmlSettle";
import { planRounds, standOut, type Box, type Picture } from "./ink";
import { parseColor } from "./visibility";

/**
 * Draws a web page the way the PDF check does: once as it is and once without a piece of text. A browser can
 * draw a page as part of an SVG picture, and loads nothing from other servers and runs no script while doing so.
 */

const SCALE = 2;
/** The page is drawn in pieces of this height. Larger ones are more than some browsers can draw. */
const SHEET = 3 * WINDOW.height;
const MAX_HEIGHT = 13 * SHEET;
const MAX_ROUNDS = 8;
/** Share of its ink a word needs so that people can read it. Words nothing hides have all of it, small grey ones included. */
const MIN_INK = 0.4;
/** The same for its height. A narrow slot can show much ink and still no letter. */
const MIN_HEIGHT = 0.5;
const LARGE_FONT_PX = 32;
/** If this much ink stands where no word should be, the picture is laid out differently and says nothing. Usual is up to 0.003. */
const MAX_STRAY = 0.03;
/** Below this, two pixels are the same for a reader. */
const SAME = 6;
/** If more of its place than this is one colour, a word is a bar and not letters. */
const MAX_FILL = 0.92;

export interface Word {
  readonly text: string;
  /** Its place in the text node. */
  readonly start: number;
  /** In pixels from the upper left corner of the page. */
  readonly boxes: readonly Box[];
}

/** One text node, with the element that surrounds it in the file. */
export interface Passage {
  readonly element: Element;
  readonly node: Text;
  readonly words: readonly Word[];
}

export type Print = "clear" | "faint" | "cut" | "none";

const HTML = "http://www.w3.org/1999/xhtml";
const MARKER_STYLE = "all:inherit!important;display:contents!important";
const MUTED_STYLE = `${MARKER_STYLE};visibility:hidden!important`;

/** Part of the page that is drawn at once. */
interface Sheet {
  readonly left: number;
  readonly top: number;
  readonly height: number;
}

/** Changes for one drawing: elements to leave out, and elements to move down. */
export interface Changes {
  readonly without?: readonly Element[];
  readonly shifted?: { readonly elements: readonly Element[]; readonly by: number };
}

const strictly = (values: Readonly<Record<string, string | number>>): string => Object.entries(values).map(([name, value]) => `${name}:${value}!important`).join(";");
/** The parts around the page have to be out of reach for its rules. */
const outside = (values: Readonly<Record<string, string | number>>): string => strictly({ all: "initial", ...values });
const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
/** Signs that a picture file must not contain. */
const clean = (text: string): string =>
  text.replace(/[\0-\x08\v\f\x0e-\x1f\ufffe\uffff]/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\ufffd");

/** The opened page as an SVG picture, with a marker around every text that can hide it without moving anything. */
export class Drawing {
  /** The rules of the page could not be compared with those of the picture. */
  readonly isUnsure: boolean;
  readonly #root: HTMLElement;
  readonly #twins = new Map<Element, HTMLElement>();
  readonly #markers = new Map<Text, HTMLElement>();
  readonly #name = `x-${Math.random().toString(36).slice(2)}`;
  #layer = "display:none";
  readonly #ground: string;
  readonly #look: string;
  #parts = "";

  /** `backs` are boxes that a browser does not show, but its pictures do. */
  constructor(doc: Document, view: Window, passages: readonly Passage[], backs: readonly HTMLElement[]) {
    const canvas = canvasOf(doc, view);
    this.#ground = canvas.color;
    this.#look = strictly({ "font-size": view.getComputedStyle(doc.documentElement).fontSize, "color-scheme": canvas.isDark ? "dark" : "light" });
    this.#root = doc.documentElement.cloneNode(true) as HTMLElement;
    const elements = [...doc.querySelectorAll<HTMLElement>("*")];
    const twins = [this.#root, ...this.#root.querySelectorAll<HTMLElement>("*")];
    const [texts, copies] = [doc.documentElement, this.#root].map((root) => {
      const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const found: Text[] = [];
      while (walker.nextNode()) found.push(walker.currentNode as Text);
      return found;
    }) as [Text[], Text[]];
    for (const [index, twin] of twins.entries()) {
      if (twin.localName === "style") twin.textContent = fixSizes(twin.textContent!, WINDOW);
      if (twin.localName === "template") (twin as unknown as HTMLTemplateElement).content.replaceChildren();
      // Names that only HTML allows, such as `<o:p>` from Word, would spoil the picture.
      for (const { name, namespaceURI } of [...twin.attributes]) if (!namespaceURI && !/^(?!xmlns$)[A-Za-z_][\w.-]*$/.test(name)) twin.removeAttribute(name);
      if (twin.hasAttribute("style")) twin.setAttribute("style", fixSizes(twin.getAttribute("style")!, WINDOW));
      if (!/[^\w.-]/.test(twin.localName)) continue;
      const plain = doc.createElement(twin.localName.replace(/[^\w.-]/g, "-"));
      for (const { name, value } of twin.attributes) plain.setAttribute(name, value);
      plain.append(...twin.childNodes);
      twin.replaceWith(plain);
      twins[index] = plain;
    }
    for (const [index, element] of elements.entries()) this.#twins.set(element, twins[index]!);
    const copyOf = new Map(texts.map((text, index) => [text, copies[index]!]));
    for (const { node } of passages) {
      // The name is random, so a page cannot have rules for it.
      const marker = doc.createElement(this.#name);
      marker.setAttribute("style", MARKER_STYLE);
      const copy = copyOf.get(node)!;
      copy.replaceWith(marker);
      marker.append(copy);
      this.#markers.set(node, marker);
    }
    const owner = groundOwner(doc, view);
    if (owner) this.#layer = layerOf(doc, view, owner);

    const picture = new DOMParser().parseFromString(this.svg()({ left: 0, top: 0, height: SHEET }), "image/svg+xml");
    const inner = [...picture.querySelectorAll("foreignObject *")].filter(({ localName }) => localName !== this.#name);
    this.isUnsure = inner.length !== elements.length;
    // What the rules of the page say stays valid, even if a rule does not fit the picture.
    if (!this.isUnsure) for (const { index, part, names } of compareRules(doc, elements, picture, inner)) this.#pin(elements[index]!, view, part, names);
    if (owner) this.#twins.get(owner)!.style.setProperty("background", "none", "important");
    // The window has taken this over, too.
    this.#twins.get(windowOf(doc, view).owner)!.style.setProperty("overflow", "visible", "important");
    for (const back of backs) for (const element of [back, ...back.querySelectorAll("*")]) this.#twins.get(element)!.style.setProperty("visibility", "hidden", "important");
  }

  #pin(element: Element, view: Window, part: Difference["part"], names: ReadonlySet<string>): void {
    const style = view.getComputedStyle(element, part);
    const twin = this.#twins.get(element)!;
    const values = [...names].map((name) => [name, style.getPropertyValue(name)] as const).filter(([, value]) => value !== "");
    if (!part) {
      for (const [name, value] of values) twin.style.setProperty(name, value, "important");
      return;
    }
    if (!twin.hasAttribute(this.#name)) twin.setAttribute(this.#name, String(this.#parts.length));
    this.#parts += `[${this.#name}="${twin.getAttribute(this.#name)!}"]:not(#a#a#a#a#a#a)${part}{${strictly(Object.fromEntries(values))}}`;
  }

  /** Gives back what writes down one piece of the picture. */
  svg(muted: readonly Passage[] = [], { without = [], shifted }: Changes = {}): (sheet: Sheet) => string {
    const undo: (() => void)[] = [];
    const change = (element: HTMLElement, set: () => void) => {
      const before = element.getAttribute("style");
      undo.push(() => (before === null ? element.removeAttribute("style") : element.setAttribute("style", before)));
      set();
    };
    for (const { node } of muted) {
      const marker = this.#markers.get(node)!;
      change(marker, () => marker.setAttribute("style", MUTED_STYLE));
    }
    for (const element of without) {
      const twin = this.#twins.get(element)!;
      change(twin, () => twin.style.setProperty("display", "none", "important"));
    }
    for (const element of shifted?.elements ?? []) {
      const twin = this.#twins.get(element)!;
      const [x = "0px", y = "0px"] = element.ownerDocument.defaultView!.getComputedStyle(element).translate.replace("none", "").split(" ").filter(Boolean);
      change(twin, () => twin.style.setProperty("translate", `${x} calc(${y} + ${shifted!.by}px)`, "important"));
    }
    const page = new XMLSerializer().serializeToString(this.#root);
    for (const step of undo.reverse()) step();
    const window = { display: "block", width: `${WINDOW.width}px` };
    const content = clean(`<${this.#name} xmlns="${HTML}" style="${escape(this.#layer)}"></${this.#name}>${page}`);
    const rules = clean(escape(`${this.#name}::before,${this.#name}::after{content:none!important;display:none!important}${this.#parts}`));
    // Rules for `:root` and units such as `rem` look at the outermost element, which is the picture here.
    return ({ left, top, height }) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="${WINDOW.width}" height="${height}" style="${outside({ ...window, height: `${height}px` })};${this.#look}"><style>${rules}</style>`
      + `<rect width="100%" height="100%" style="${outside({ width: "100%", height: "100%", fill: this.#ground })}"/>`
      + `<foreignObject x="${-left}" y="${-top}" width="${WINDOW.width}" height="${WINDOW.height}" style="${outside({ ...window, height: `${WINDOW.height}px`, x: `${-left}px`, y: `${-top}px`, overflow: "visible" })}">${content}</foreignObject></svg>`;
  }
}

/**
 * The window is painted with the background of `<html>` or, if it has none, of `<body>`, repeated up to all its
 * edges. In the picture both are ordinary boxes, so a layer behind them takes this over.
 */
export function groundOwner(doc: Document, view: Window): HTMLElement | null {
  const hasGround = (element: Element) => {
    const { backgroundColor, backgroundImage } = view.getComputedStyle(element);
    return backgroundImage !== "none" || parseColor(backgroundColor)[3] > 0;
  };
  if (hasGround(doc.documentElement)) return doc.documentElement;
  return passesOn(doc, view) && hasGround(doc.body) ? doc.body : null;
}

function layerOf(doc: Document, view: Window, owner: HTMLElement): string {
  const own = view.getComputedStyle(owner);
  const { filter, opacity } = view.getComputedStyle(doc.documentElement);
  const box = doc.documentElement.getBoundingClientRect();
  // A fixed picture moves along with the window.
  const isFixed = own.backgroundAttachment === "fixed";
  const area = isFixed ? { left: 0, top: 0, right: WINDOW.width, bottom: WINDOW.height } : box;
  const width = 2 * WINDOW.width;
  const height = Math.max(MAX_HEIGHT, box.bottom);
  return outside({
    ...Object.fromEntries(["color", "image", "size", "position", "blend-mode", "repeat"].map((name) => [`background-${name}`, own.getPropertyValue(`background-${name}`)])),
    ...(isFixed ? { "background-repeat": "repeat" } : {}),
    "background-origin": "content-box", "background-clip": "border-box", filter, opacity,
    position: "absolute", left: 0, top: 0, "z-index": -2147483647, "box-sizing": "border-box", width: `${width}px`, height: `${height}px`,
    padding: [area.top, width - area.right, height - area.bottom, area.left].map((edge) => `${Math.max(0, edge)}px`).join(" "),
  });
}

/** Colour of a window without a page. */
function canvasOf(doc: Document, view: Window): { readonly color: string; readonly isDark: boolean } {
  const probe = doc.createElement("div");
  probe.style.cssText = "background-color:Canvas!important;display:none!important";
  doc.documentElement.append(probe);
  const [r, g, b] = parseColor(view.getComputedStyle(probe).backgroundColor);
  probe.remove();
  return { color: `rgb(${r},${g},${b})`, isDark: r + g + b < 384 };
}

async function drawSheet(svg: (sheet: Sheet) => string, sheet: Sheet): Promise<Picture> {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg(sheet))}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = WINDOW.width * SCALE;
  canvas.height = sheet.height * SCALE;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const picture = context.getImageData(0, 0, canvas.width, canvas.height);
  canvas.width = canvas.height = 0;
  return picture;
}

/** How much ink a word has if nothing hides it, in pixels of the picture. */
class InkMeter {
  readonly #context: CanvasRenderingContext2D;
  readonly #known = new Map<string, { readonly ink: number; readonly rows: number; readonly height: number }>();

  constructor(doc: Document) {
    const canvas = doc.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 400;
    this.#context = canvas.getContext("2d", { willReadFrequently: true })!;
  }

  expect(text: string, style: CSSStyleDeclaration, lineHeight: number): { readonly ink: number; readonly rows: number } {
    const size = Math.min(100, Number.parseFloat(style.fontSize) || 16);
    const font = `${style.fontStyle} ${style.fontWeight} ${size}px ${style.fontFamily}`;
    const shown = style.textTransform === "uppercase" ? text.toUpperCase() : text;
    const key = `${font}|${shown}`;
    let entry = this.#known.get(key);
    if (!entry) {
      const context = this.#context;
      const { width, height } = context.canvas;
      context.setTransform(SCALE, 0, 0, SCALE, 0, 0);
      context.font = font;
      context.clearRect(0, 0, width, height);
      const { width: advance, fontBoundingBoxAscent, fontBoundingBoxDescent } = context.measureText(shown);
      context.fillText(shown, 4, 130);
      const right = Math.min(width, Math.ceil((advance + 8) * SCALE));
      const { data } = context.getImageData(0, 0, Math.max(1, right), height);
      let ink = 0;
      let first = -1;
      let last = -1;
      for (let index = 3; index < data.length; index += 4) {
        if (data[index]! < 153) continue;
        ink += 1;
        last = Math.floor(index / 4 / Math.max(1, right));
        if (first === -1) first = last;
      }
      entry = { ink, rows: last - first + 1, height: fontBoundingBoxAscent + fontBoundingBoxDescent };
      this.#known.set(key, entry);
    }
    // Text shrunk by a transform has less ink. A turned line has a higher box, which says nothing about its size.
    const shrink = Math.min(1, lineHeight / (entry.height || 1));
    return { ink: entry.ink * shrink ** 2, rows: entry.rows * shrink };
  }
}

interface Tally {
  clear: number;
  faint: number;
  /** Rows of the picture with readable ink. Of several boxes, the one with the most. */
  rows: number;
  /** Number of points in these rows. */
  room: number;
}

export interface Prints {
  /** Null if the word was not drawn, "unknown" if too much lies in its place to look at it alone. */
  readonly printOf: (word: Word) => Print | "unknown" | null;
  /** The picture shows the text in other places than the page. Then its answers are worth nothing. */
  readonly isAstray: boolean;
  /** The page is too long. Only its beginning was drawn. */
  readonly isCut: boolean;
}

const at = ({ data }: Picture, index: number) => [data[index]!, data[index + 1]!, data[index + 2]!] as const;

/** Letters rarely fill their box. Leaving out its edges keeps close lines apart. */
const core = ({ left, top, right, bottom }: Box): Box => ({ left, right, top: top + (bottom - top) * 0.15, bottom: bottom - (bottom - top) * 0.15 });

/** Finds out what is left of each word in the drawn page. */
export async function printsOf(doc: Document, drawing: Drawing, passages: readonly Passage[], changes: Changes = {}): Promise<Prints> {
  const view = doc.defaultView!;
  const isDrawn = ({ left, top, right, bottom }: Box) => right > 0 && left < MAX_RIGHT && bottom > 0 && top < MAX_HEIGHT;
  // Rules can ask for the height of the window. Then a sheet has to be as high as one.
  const isBound = [...doc.querySelectorAll("style")].some(({ textContent }) => /@(?:media|custom-media)[^{;]*(?:height|orientation|aspect-ratio)/i.test(textContent));
  const size = isBound ? WINDOW.height : SHEET;
  const rounds = planRounds(passages.map(({ words }, id) => ({ id, boxes: words.flatMap(({ boxes }) => boxes.map(core)).filter(isDrawn) })), MAX_ROUNDS);
  const isAside = ({ right }: Box) => right > WINDOW.width;
  /** Numbers of the sheets with these texts. Odd ones lie to the right of the window. */
  const sheetsOf = (ids: readonly number[]) => new Set(ids.flatMap((id) => passages[id]!.words.flatMap(({ boxes }) => boxes.filter(isDrawn).flatMap((box) =>
    [Math.floor(Math.max(0, box.top) / size), Math.min(MAX_HEIGHT / size - 1, Math.floor(box.bottom / size))].flatMap((row) => (isAside(box) ? [row * 2, row * 2 + 1] : [row * 2]))))));
  const lowest = passages.flatMap(({ words }) => words.flatMap(({ boxes }) => boxes.filter(isDrawn).map(({ bottom }) => Math.ceil(bottom)))).reduce((most, bottom) => Math.max(most, bottom), 1);
  const sheetAt = (number: number): Sheet => {
    const top = Math.floor(number / 2) * size;
    return { left: (number % 2) * WINDOW.width, top, height: isBound ? size : Math.max(1, Math.min(size, lowest + 40 - top)) };
  };
  const complete = drawing.svg([], changes);
  const tallies = new Map<Word, Tally>();
  let printed = 0;
  let stray = 0;

  const without = rounds.map((round) => drawing.svg(round.map((id) => passages[id]!), changes));
  for (const number of [...sheetsOf(passages.map((_, id) => id))].sort((a, b) => a - b)) {
    const sheet = sheetAt(number);
    const page = await drawSheet(complete, sheet);
    for (const [index, round] of rounds.entries()) {
      if (!sheetsOf(round).has(number)) continue;
      const rest = await drawSheet(without[index]!, sheet);
      const { width, height } = page;
      const [left, right] = [page, rest].map(({ data }) => new Uint32Array(data.buffer)) as [Uint32Array, Uint32Array];
      /** 0 for the same colour, otherwise 1 plus how well the pixel stands out. */
      const levels = new Uint8Array(width * height);
      let changed = 0;
      for (let pixel = 0; pixel < levels.length; pixel += 1) {
        if (left[pixel] === right[pixel]) continue;
        const place = pixel * 4;
        const [r, g, b] = at(page, place);
        const [r2, g2, b2] = at(rest, place);
        if (Math.abs(r - r2) + Math.abs(g - g2) + Math.abs(b - b2) <= SAME) continue;
        levels[pixel] = 1 + standOut([r, g, b], [r2, g2, b2]);
        if (levels[pixel] === 3) changed += 1;
      }
      let counted = 0;
      for (const id of round) {
        for (const word of passages[id]!.words) {
          const tally = tallies.get(word) ?? { clear: 0, faint: 0, rows: 0, room: 0 };
          tallies.set(word, tally);
          for (const box of word.boxes) {
            const isLarge = box.bottom - box.top >= LARGE_FONT_PX;
            const top = (box.top - sheet.top) * SCALE;
            const bottom = (box.bottom - sheet.top) * SCALE;
            const start = Math.max(0, Math.floor((box.left - sheet.left) * SCALE));
            const end = Math.min(width, (box.right - sheet.left) * SCALE);
            if (start >= end) continue;
            let rows = 0;
            for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, bottom); y += 1) {
              const before = tally.clear;
              for (let x = start; x < end; x += 1) {
                const change = levels[y * width + x]!;
                if (change === 0) continue;
                if (change === 3) counted += 1;
                if (change === 3 || change === 2 && isLarge) tally.clear += 1;
                else tally.faint += 1;
              }
              if (tally.clear === before) continue;
              rows += 1;
              tally.room += end - start;
            }
            // A line can go on in the next sheet.
            tally.rows = top < 0 ? tally.rows + rows : Math.max(tally.rows, rows);
          }
        }
      }
      printed += changed;
      stray += Math.max(0, changed - counted);
    }
  }

  const meter = new InkMeter(doc);
  const inWord = new Map(passages.flatMap(({ words, element }) => words.map((word) => [word, element] as const)));
  return {
    isAstray: stray > printed * MAX_STRAY,
    isCut: passages.some(({ words }) => words.some(({ boxes }) => boxes.some(({ top }) => top >= MAX_HEIGHT))),
    printOf: (word) => {
      const tally = tallies.get(word);
      if (!word.boxes.some(isDrawn)) return null;
      if (!tally) return "unknown";
      const { ink, rows } = meter.expect(word.text, view.getComputedStyle(inWord.get(word)!), Math.max(...word.boxes.map(({ top, bottom }) => bottom - top)));
      if ([...word.text].length > 1 && tally.clear > tally.room * MAX_FILL) return "cut";
      if (tally.clear > 0 && tally.clear >= ink * MIN_INK && tally.rows >= rows * MIN_HEIGHT) return "clear";
      if (tally.faint > 0 && tally.clear + tally.faint >= ink * MIN_INK) return "faint";
      return tally.clear > 0 ? "cut" : tally.faint > 0 ? "faint" : "none";
    },
  };
}

