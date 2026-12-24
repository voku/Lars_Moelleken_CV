import { copyPage, LINE_MARKER, type PageCopy } from "./htmlCopy";
import { boxesIn, cutWords, MAX_RIGHT, partsOf, WINDOW, withFrame } from "./htmlFrame";
import { passesOn, px, windowOf } from "./htmlPage";
import { drawnSize } from "./htmlSpace";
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
/** A font can have letters far smaller than its size says. In pixels. */
const MIN_LETTER_HEIGHT = 2.5;
/** Fewer different shapes than this for the 26 letters, and nobody can read a font. */
const MIN_SHAPES = 13;
/** If this much ink stands where no word should be, the words may have ink of others. Usual is up to 0.003. */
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

export type Print = "clear" | "faint" | "cut" | "tiny" | "none";

/** What makes a box larger counts only once. */
const MARKER_STYLE = "all:inherit!important;direction:inherit!important;display:contents!important;zoom:1!important";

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

const written = (values: Readonly<Record<string, string | number>>): string => Object.entries(values).map(([name, value]) => `${name}:${value}`).join(";");
const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** The opened page as an SVG picture, with a marker around every text that can hide it without moving anything. */
export class Drawing {
  readonly #copy: PageCopy;
  readonly #name = `x-${Math.random().toString(36).slice(2)}`;
  readonly #layer: string;
  readonly #look: string;
  readonly #writing: string;
  readonly #ground: string;
  #misplaced: Promise<ReadonlySet<Word>> | undefined;

  /** `backs` are boxes that a browser does not show, but its pictures do. */
  constructor(doc: Document, view: Window, private readonly passages: readonly Passage[], backs: readonly Element[]) {
    const canvas = canvasOf(doc, view);
    this.#ground = canvas.color;
    this.#look = `color-scheme:${canvas.isDark ? "dark" : "light"}`;
    // The window takes over the direction of the lines, too.
    this.#writing = view.getComputedStyle(passesOn(doc, view) ? doc.body : doc.documentElement).writingMode;
    this.#copy = copyPage(doc, view, new Set(passages.map(({ node }) => node)), this.#name);
    const set = (element: Element, name: string, value: string) => this.#copy.twins.get(element)?.style.setProperty(name, value);
    const owner = groundOwner(doc, view);
    this.#layer = owner ? layerOf(doc, view, owner) : "display:none";
    if (owner) set(owner, "background", "none");
    set(doc.documentElement, "writing-mode", this.#writing);
    // The window has taken this over, too.
    set(windowOf(doc, view).owner, "overflow", "visible");
    for (const back of backs) for (const element of [back, ...back.querySelectorAll("*")]) set(element, "visibility", "hidden");
  }

  /** Gives back what writes down one piece of the picture. */
  svg(muted: readonly Passage[] = [], { without = [], shifted }: Changes = {}): (sheet: Sheet) => string {
    const { twins, markers, root, rules } = this.#copy;
    const undo: (() => void)[] = [];
    const change = (element: Element, name: string, value: string) => {
      const twin = twins.get(element);
      if (!twin) return;
      const before = twin.style.getPropertyValue(name);
      undo.push(() => twin.style.setProperty(name, before));
      twin.style.setProperty(name, value);
    };
    for (const { node } of muted) {
      const marker = markers.get(node);
      marker?.setAttribute(this.#name, "off");
      undo.push(() => marker?.removeAttribute(this.#name));
    }
    for (const element of without) change(element, "display", "none");
    for (const element of shifted?.elements ?? []) {
      const [x = "0px", y = "0px"] = element.ownerDocument.defaultView!.getComputedStyle(element).translate.replace("none", "").split(" ").filter(Boolean);
      change(element, "translate", `${x} calc(${y} + ${shifted!.by}px)`);
    }
    const page = new XMLSerializer().serializeToString(root);
    for (const step of undo.reverse()) step();
    const style = escape(`${rules}\n${this.#name}{${MARKER_STYLE}}${this.#name}.${LINE_MARKER}{all:unset!important;display:inline!important}[${this.#name}=off],${this.#name}[${this.#name}=off]{visibility:hidden!important}`);
    return ({ left, top, height }) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="${WINDOW.width}" height="${height}" style="display:block;${this.#look}"><style>${style}</style>`
      + `<rect width="100%" height="100%" fill="${this.#ground}"/>`
      + `<foreignObject x="${-left}" y="${-top}" width="${WINDOW.width}" height="${WINDOW.height}" style="overflow:visible;writing-mode:${this.#writing}">`
      + `<div xmlns="http://www.w3.org/1999/xhtml" style="${escape(this.#layer)}"></div>${page}</foreignObject></svg>`;
  }

  /** Words that stand somewhere else in the picture than on the page. Nothing can be said about them. */
  misplaced(): Promise<ReadonlySet<Word>> {
    return this.#misplaced ??= this.#compare();
  }

  async #compare(): Promise<ReadonlySet<Word>> {
    for (const marker of this.#copy.markers.values()) marker.setAttribute(this.#name, "on");
    // A picture tells nothing about its inside, but the same file as part of a page does. Browsers lay out a picture in a window of this size.
    const picture = new DOMParser().parseFromString(this.svg()({ left: 0, top: 0, height: WINDOW.height }), "image/svg+xml");
    for (const marker of this.#copy.markers.values()) marker.removeAttribute(this.#name);
    return withFrame(false, { width: 300, height: 150 }, async (doc) => {
      doc.body.style.margin = "0";
      doc.body.append(doc.importNode(picture.documentElement, true));
      await partsOf(doc);
      const markers = doc.querySelectorAll(`[${this.#name}]`);
      const places = new Map([...this.#copy.markers.keys()].map((node, index) => [node, markers[index]?.firstChild as Text | undefined]));
      const range = doc.createRange();
      const found = new Set<Word>();
      for (const { node, words } of this.passages) {
        const copy = places.get(node);
        const starts = copy ? [...cutWords(copy.data)] : [];
        for (const [index, word] of words.entries()) {
          if (word.boxes.length === 0) continue;
          const start = starts[index];
          const boxes = start && copy ? boxesIn(range, copy, start.index, start[0].length) : [];
          if (boxes.length !== word.boxes.length || !boxes.every((box, at) => isSamePlace(box, word.boxes[at]!))) found.add(word);
        }
      }
      return found;
    });
  }
}

function isSamePlace(box: Box, other: Box): boolean {
  const most = Math.max(1, (box.bottom - box.top) * 0.1);
  return (["left", "top", "right", "bottom"] as const).every((side) => Math.abs(box[side] - other[side]) <= most);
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
  // Some pages go on to the left or to the right of the window.
  const width = 3 * WINDOW.width;
  const height = Math.max(MAX_HEIGHT, box.bottom);
  return written({
    ...Object.fromEntries(["color", "image", "size", "position", "blend-mode", "repeat"].map((name) => [`background-${name}`, own.getPropertyValue(`background-${name}`)])),
    ...(isFixed ? { "background-repeat": "repeat" } : {}),
    "background-origin": "content-box", "background-clip": "border-box", filter, opacity,
    position: "absolute", left: `${-WINDOW.width}px`, top: 0, "z-index": -2147483647, "box-sizing": "border-box", width: `${width}px`, height: `${height}px`,
    padding: [area.top, 2 * WINDOW.width - area.right, height - area.bottom, WINDOW.width + area.left].map((edge) => `${Math.max(0, edge)}px`).join(" "),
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
  readonly #blurred = new Map<string, boolean>();
  readonly #known = new Map<string, { readonly ink: number; readonly rows: number; readonly height: number }>();

  constructor(doc: Document) {
    const canvas = doc.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 400;
    this.#context = canvas.getContext("2d", { willReadFrequently: true })!;
  }

  /** True if a font draws many letters alike, for example as dots. */
  isBlurred({ fontFamily, fontWeight, fontStyle }: CSSStyleDeclaration): boolean {
    const font = `${fontStyle} ${fontWeight} 32px ${fontFamily}`;
    let known = this.#blurred.get(font);
    if (known === undefined) {
      const context = this.#context;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.font = font;
      const shapes = [..."abcdefghijklmnopqrstuvwxyz"].map((letter) => {
        context.clearRect(0, 0, 80, 80);
        context.fillText(letter, 10, 50);
        return context.getImageData(0, 0, 80, 80).data.join("");
      });
      this.#blurred.set(font, known = new Set(shapes).size < MIN_SHAPES);
    }
    return known;
  }

  /** `drawn` is the size of the letters after all changes of the boxes around them. */
  expect(text: string, style: CSSStyleDeclaration, lineHeight: number, drawn: number): { readonly ink: number; readonly rows: number } {
    const full = px(style.fontSize) || 16;
    const size = Math.min(100, full);
    const font = `${style.fontStyle} ${style.fontWeight} ${size}px ${style.fontFamily}`;
    const shown = style.textTransform === "uppercase" ? text.toUpperCase() : text;
    // Of letters with an outline or a shadow, the outline is enough. Their inside can have the colour of the paper.
    const outline = px(style.webkitTextStrokeWidth) > 0 ? px(style.webkitTextStrokeWidth) * size / full : style.textShadow === "none" ? 0 : size / full;
    const key = `${font}|${outline}|${shown}`;
    let entry = this.#known.get(key);
    if (!entry) {
      const context = this.#context;
      const { width, height } = context.canvas;
      context.setTransform(SCALE, 0, 0, SCALE, 0, 0);
      context.font = font;
      const { width: advance, fontBoundingBoxAscent, fontBoundingBoxDescent, actualBoundingBoxAscent, actualBoundingBoxDescent } = context.measureText(shown);
      const up = Math.ceil(actualBoundingBoxAscent) + 2;
      const right = Math.max(1, Math.min(width, Math.ceil((advance + 8) * SCALE)));
      const rowCount = Math.max(1, Math.min(height, (up + Math.ceil(actualBoundingBoxDescent) + 2) * SCALE));
      const measure = (draw: () => void) => {
        context.clearRect(0, 0, right, rowCount);
        draw();
        const { data } = context.getImageData(0, 0, right, rowCount);
        let ink = 0;
        let first = -1;
        let last = -1;
        for (let index = 3; index < data.length; index += 4) {
          if (data[index]! < 153) continue;
          ink += 1;
          last = Math.floor(index / 4 / right);
          if (first === -1) first = last;
        }
        return { ink, rows: last - first + 1 };
      };
      entry = { ...measure(() => context.fillText(shown, 4, up)), height: fontBoundingBoxAscent + fontBoundingBoxDescent };
      if (outline > 0) {
        context.lineWidth = outline;
        entry = { ...entry, ink: Math.min(entry.ink, measure(() => context.strokeText(shown, 4, up)).ink) };
      }
      this.#known.set(key, entry);
    }
    // Text shrunk by a transform has less ink. A turned line has a higher box, which says nothing about its size.
    const by = Math.min(drawn / size, lineHeight / (entry.height || 1));
    return { ink: entry.ink * by ** 2, rows: entry.rows * by };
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
  /** Texts leave ink far from their place. Then the answers are worth nothing. */
  readonly isAstray: boolean;
  /** The page is too long. Only its beginning was drawn. */
  readonly isCut: boolean;
}

const at = ({ data }: Picture, index: number) => [data[index]!, data[index + 1]!, data[index + 2]!] as const;

/** Letters rarely fill their box. Leaving out its edges keeps close lines apart. */
const core = ({ left, top, right, bottom }: Box): Box => ({ left, right, top: top + (bottom - top) * 0.15, bottom: bottom - (bottom - top) * 0.15 });

/** How far shadows and lines of a text reach out of its box. */
function reachOf(element: Element, view: Window): number {
  const { textShadow, textUnderlineOffset } = view.getComputedStyle(element.closest("a,u,ins") ?? element);
  const shadows = textShadow === "none" ? [] : textShadow.replace(/\([^)]*\)/g, "").split(",").map((shadow) => (shadow.match(/-?[\d.]+px/g) ?? []).map((size) => Math.abs(Number.parseFloat(size))));
  return Math.max(Number.parseFloat(textUnderlineOffset) || 0, ...shadows.map(([x = 0, y = 0, blur = 0]) => Math.max(x, y) + blur));
}

const grown = ({ left, top, right, bottom }: Box, by: number): Box => ({ left: left - by, top: top - by, right: right + by, bottom: bottom + by });

/** Height of a first letter that a rule makes as high as several lines. The browser gives it the box of a small one. */
function capOf(element: Element, view: Window): number {
  const lines = Number.parseFloat(view.getComputedStyle(element, "::first-letter").getPropertyValue("initial-letter")) || 0;
  return lines * 2 * px(view.getComputedStyle(element).fontSize);
}

/** What a piece of text changes in one sheet. */
class Trace {
  /** For each pixel: 0 for the same colour, otherwise 1 plus how well it stands out. */
  readonly #levels: Uint8Array;
  readonly #width: number;
  /** Number of pixels that stand out. */
  count = 0;

  constructor(page: Picture, rest: Picture, private readonly sheet: Sheet) {
    this.#width = page.width;
    this.#levels = new Uint8Array(page.width * page.height);
    const [left, right] = [page, rest].map(({ data }) => new Uint32Array(data.buffer)) as [Uint32Array, Uint32Array];
    for (let pixel = 0; pixel < this.#levels.length; pixel += 1) {
      if (left[pixel] === right[pixel]) continue;
      const [r, g, b] = at(page, pixel * 4);
      const [r2, g2, b2] = at(rest, pixel * 4);
      if (Math.abs(r - r2) + Math.abs(g - g2) + Math.abs(b - b2) <= SAME) continue;
      this.#levels[pixel] = 1 + standOut([r, g, b], [r2, g2, b2]);
      if (this.#levels[pixel] === 3) this.count += 1;
    }
  }

  /** Places of the first and after the last pixel in each row of the picture that crosses the box. */
  *#rowsIn({ left, top, right, bottom }: Box): Generator<readonly [number, number]> {
    const start = Math.max(0, Math.floor((left - this.sheet.left) * SCALE));
    const end = Math.min(this.#width, (right - this.sheet.left) * SCALE);
    if (start >= end) return;
    for (let y = Math.max(0, Math.floor((top - this.sheet.top) * SCALE)); y < Math.min(this.#levels.length / this.#width, (bottom - this.sheet.top) * SCALE); y += 1) yield [y * this.#width + start, y * this.#width + end];
  }

  add(tally: Tally, box: Box, isLarge: boolean): void {
    let rows = 0;
    for (const [start, end] of this.#rowsIn(box)) {
      const before = tally.clear;
      for (let place = start; place < end; place += 1) {
        const level = this.#levels[place]!;
        if (level === 0) continue;
        if (level === 3 || level === 2 && isLarge) tally.clear += 1;
        else tally.faint += 1;
      }
      if (tally.clear === before) continue;
      rows += 1;
      tally.room += end - start;
    }
    // A line can go on in the next sheet.
    tally.rows = box.top < this.sheet.top ? tally.rows + rows : Math.max(tally.rows, rows);
  }

  wipe(box: Box): void {
    for (const [start, end] of this.#rowsIn(box)) {
      for (let place = start; place < end; place += 1) {
        if (this.#levels[place] === 3) this.count -= 1;
        this.#levels[place] = 0;
      }
    }
  }
}

/** Finds out what is left of each word in the drawn page. */
export async function printsOf(doc: Document, drawing: Drawing, passages: readonly Passage[], changes: Changes = {}): Promise<Prints> {
  const view = doc.defaultView!;
  const isDrawn = ({ left, top, right, bottom }: Box) => right > WINDOW.width - MAX_RIGHT && left < MAX_RIGHT && bottom > 0 && top < MAX_HEIGHT;
  const misplaced = await drawing.misplaced();
  /** Height of a line of the font. The box of a turned line says nothing about it. */
  const sizes = passages.map(({ element }) => drawnSize(element, view) * 1.15);
  const reach = passages.map(({ element }) => reachOf(element, view));
  const rounds = planRounds(passages.map(({ words }, id) => ({ id, boxes: words.flatMap(({ boxes }) => boxes.map((box) => (reach[id]! > 2 ? grown(box, reach[id]!) : core(box)))).filter(isDrawn) })), MAX_ROUNDS);
  /** Numbers of the sheets with these texts. Of three in a row, one shows the window, one what is right of it, and one what is left of it. */
  const sheetsOf = (ids: readonly number[]) => new Set(ids.flatMap((id) => passages[id]!.words.flatMap(({ boxes }) => boxes.filter(isDrawn).flatMap((box) =>
    [Math.floor(Math.max(0, box.top) / SHEET), Math.min(MAX_HEIGHT / SHEET - 1, Math.floor(box.bottom / SHEET))]
      .flatMap((row) => [row * 3, ...(box.right > WINDOW.width ? [row * 3 + 1] : []), ...(box.left < 0 ? [row * 3 + 2] : [])])))));
  const lowest = passages.flatMap(({ words }) => words.flatMap(({ boxes }) => boxes.filter(isDrawn).map(({ bottom }) => Math.ceil(bottom)))).reduce((most, bottom) => Math.max(most, bottom), 1);
  const sheetAt = (number: number): Sheet => {
    const top = Math.floor(number / 3) * SHEET;
    return { left: [0, WINDOW.width, -WINDOW.width][number % 3]!, top, height: Math.max(1, Math.min(SHEET, lowest + 40 - top)) };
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
      const trace = new Trace(page, rest, sheet);
      printed += trace.count;
      for (const id of round) {
        for (const word of passages[id]!.words) {
          const tally = tallies.get(word) ?? { clear: 0, faint: 0, rows: 0, room: 0 };
          tallies.set(word, tally);
          for (const box of word.boxes) trace.add(tally, box, Math.min(box.bottom - box.top, sizes[id]!) >= LARGE_FONT_PX);
        }
      }
      for (const id of round) for (const { boxes } of passages[id]!.words) for (const box of boxes) trace.wipe(grown(box, reach[id]! + capOf(passages[id]!.element, view) + (box.bottom - box.top) / 2));
      stray += trace.count;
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
      if (!tally || misplaced.has(word)) return "unknown";
      const element = inWord.get(word)!;
      const { ink, rows } = meter.expect(word.text, view.getComputedStyle(element), Math.max(...word.boxes.map(({ top, bottom }) => bottom - top)), drawnSize(element, view));
      if ([...word.text].length > 1 && tally.clear > tally.room * MAX_FILL) return reachOf(element, view) > 2 ? "unknown" : "cut";
      if (tally.clear > 0 && tally.clear >= ink * MIN_INK && tally.rows >= rows * MIN_HEIGHT) {
        if (meter.isBlurred(view.getComputedStyle(element))) return "unknown";
        // Dots and lines are always low.
        return /[\p{L}\p{N}]/u.test(word.text) && Math.max(tally.rows, rows) < MIN_LETTER_HEIGHT * SCALE ? "tiny" : "clear";
      }
      if (tally.faint > 0 && tally.clear + tally.faint >= ink * MIN_INK) return "faint";
      // One can read a shadow that lies beside the letters.
      if (reachOf(element, view) > word.boxes[0]!.bottom - word.boxes[0]!.top) return "unknown";
      return tally.clear > 0 ? "cut" : tally.faint > 0 ? "faint" : "none";
    },
  };
}

