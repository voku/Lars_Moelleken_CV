import { planRounds, standOut, type Box, type Picture } from "./ink";

/**
 * Draws a web page the way the PDF check does: once as it is and once without a piece of text. A browser can
 * draw a page as part of an SVG picture, and loads nothing from other servers and runs no script while doing so.
 */

/** Size of the window the page is opened in, like on an ordinary laptop. */
export const WINDOW = { width: 1440, height: 900 } as const;
/** Up to here, a page that is a bit too wide still shows on a common large screen. */
export const MAX_RIGHT = 1920;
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

export interface Word {
  readonly text: string;
  /** Its place in the text node. */
  readonly start: number;
  /** In pixels from the upper left corner of the page. */
  readonly boxes: readonly Box[];
}

/** One text node. Its marker surrounds it without a box of its own, so it can be hidden without moving anything. */
export interface Passage {
  readonly marker: HTMLElement;
  /** What surrounds the text in the file. */
  readonly element: Element;
  readonly node: Text;
  readonly words: readonly Word[];
}

export type Print = "clear" | "faint" | "cut" | "none";

const MARKER_STYLE = "all:inherit!important;display:contents!important";
const MUTED_STYLE = `${MARKER_STYLE};visibility:hidden!important`;

/** Puts a marker around a text node. The name is random, so a page cannot have rules for it. */
export function markText(node: Text, name: string): HTMLElement {
  const marker = node.ownerDocument.createElement(name);
  marker.setAttribute("style", MARKER_STYLE);
  node.replaceWith(marker);
  marker.append(node);
  return marker;
}

/** Tag names in capitals only fit in HTML files, not in a picture. The browser's own copy of the rules has them in small letters. */
const CAPITAL_TAGS = /(?:^|[\s,>+~}])(?:HTML|BODY|DIV|P|H[1-6]|[OU]L|LI|T[ABDHR][A-Z]*|A|SPAN|B|I|EM|STRONG|FONT|PRE|IMG)(?=[\s,.{:#[>+~])/;

/** Sizes measured by the height of the window, in pixels, because a sheet is higher than the window. */
const fixHeights = (css: string): string => css.replace(/(\d*\.?\d+)[sld]?v(h|b|min|max)\b/gi, (_, share: string, side: string) =>
  `${(Number(share) * (side.toLowerCase() === "max" ? WINDOW.width : WINDOW.height)) / 100}px`);

/** The page as an SVG picture in three parts. Between them go the height of the sheet and where the page lies on it. */
type Svg = readonly [string, string, string];

/** Part of the page that is drawn at once. */
interface Sheet {
  readonly left: number;
  readonly top: number;
  readonly height: number;
}

function svgOf(doc: Document, view: Window, ground: string, isDark: boolean): Svg {
  const root = doc.documentElement.cloneNode(true) as Element;
  const sheets = doc.querySelectorAll("style");
  root.querySelectorAll("style").forEach((style, index) => {
    const rules = sheets[index]?.sheet?.cssRules;
    style.textContent = fixHeights(rules && CAPITAL_TAGS.test(style.textContent) ? [...rules].map(({ cssText }) => cssText).join("\n") : style.textContent);
  });
  for (const element of [root, ...root.querySelectorAll("[style]")]) if (element.hasAttribute("style")) element.setAttribute("style", fixHeights(element.getAttribute("style")!));
  // Rules for `:root` and units such as `rem` look at the outermost element, which is the picture here.
  const outer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const { name, value, namespaceURI } of doc.documentElement.attributes) if (!namespaceURI && !/^(?:xmlns|width|height)$/.test(name)) outer.setAttribute(name, value);
  outer.style.setProperty("font-size", view.getComputedStyle(doc.documentElement).fontSize, "important");
  outer.style.setProperty("color-scheme", isDark ? "dark" : "light", "important");
  const serializer = new XMLSerializer();
  const start = serializer.serializeToString(outer).replace(/^<svg|\/>$|><\/svg>$/g, (part) => (part === "<svg" ? "" : ">"));
  const clean = (text: string) => text.replace(/[\0-\x08\v\f\x0e-\x1f\ufffe\uffff]/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\ufffd");
  return [
    `<svg width="${WINDOW.width}" height="`,
    clean(`"${start}<rect width="100%" height="100%" style="fill:${ground}!important"/><foreignObject width="${WINDOW.width}" height="${WINDOW.height}" style="overflow:visible!important" `),
    clean(`>${serializer.serializeToString(root)}</foreignObject></svg>`),
  ];
}

async function drawSheet([start, middle, end]: Svg, { left, top, height }: Sheet): Promise<Picture> {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`${start}${height}${middle}x="${-left}" y="${-top}"${end}`)}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = WINDOW.width * SCALE;
  canvas.height = height * SCALE;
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
}

export interface Prints {
  readonly printOf: (word: Word) => Print | null;
  /** The picture shows the text in other places than the page. Then its answers are worth nothing. */
  readonly isAstray: boolean;
  /** The page is too long. Only its beginning was drawn. */
  readonly isCut: boolean;
}

const at = ({ data }: Picture, index: number) => [data[index]!, data[index + 1]!, data[index + 2]!] as const;

/** Letters rarely fill their box. Leaving out its edges keeps close lines apart. */
const core = ({ left, top, right, bottom }: Box): Box => ({ left, right, top: top + (bottom - top) * 0.15, bottom: bottom - (bottom - top) * 0.15 });

/** Finds out what is left of each word in the drawn page. */
export async function printsOf(doc: Document, passages: readonly Passage[], ground: string, isDark: boolean): Promise<Prints> {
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
  const complete = svgOf(doc, view, ground, isDark);
  const tallies = new Map<Word, Tally>();
  let printed = 0;
  let stray = 0;

  const without = rounds.map((round) => {
    for (const id of round) passages[id]!.marker.setAttribute("style", MUTED_STYLE);
    const svg = svgOf(doc, view, ground, isDark);
    for (const id of round) passages[id]!.marker.setAttribute("style", MARKER_STYLE);
    return svg;
  });
  for (const number of [...sheetsOf(passages.map((_, id) => id))].sort((a, b) => a - b)) {
    const sheet = sheetAt(number);
    const page = await drawSheet(complete, sheet);
    for (const [index, round] of rounds.entries()) {
      if (!sheetsOf(round).has(number)) continue;
      const rest = await drawSheet(without[index]!, sheet);
      const { width, height } = page;
      const [left, right] = [page, rest].map(({ data }) => new Uint32Array(data.buffer)) as [Uint32Array, Uint32Array];
      /** 0 for the same colour, otherwise 1 plus how well the pixel stands out. */
      const changes = new Uint8Array(width * height);
      let changed = 0;
      for (let pixel = 0; pixel < changes.length; pixel += 1) {
        if (left[pixel] === right[pixel]) continue;
        const place = pixel * 4;
        const [r, g, b] = at(page, place);
        const [r2, g2, b2] = at(rest, place);
        if (Math.abs(r - r2) + Math.abs(g - g2) + Math.abs(b - b2) <= SAME) continue;
        changes[pixel] = 1 + standOut([r, g, b], [r2, g2, b2]);
        if (changes[pixel] === 3) changed += 1;
      }
      let counted = 0;
      for (const id of round) {
        for (const word of passages[id]!.words) {
          const tally = tallies.get(word) ?? { clear: 0, faint: 0, rows: 0 };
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
                const change = changes[y * width + x]!;
                if (change === 0) continue;
                if (change === 3) counted += 1;
                if (change === 3 || change === 2 && isLarge) tally.clear += 1;
                else tally.faint += 1;
              }
              if (tally.clear > before) rows += 1;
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
      if (!tally || !word.boxes.some(isDrawn)) return null;
      const { ink, rows } = meter.expect(word.text, view.getComputedStyle(inWord.get(word)!), Math.max(...word.boxes.map(({ top, bottom }) => bottom - top)));
      if (tally.clear > 0 && tally.clear >= ink * MIN_INK && tally.rows >= rows * MIN_HEIGHT) return "clear";
      if (tally.faint > 0 && tally.clear + tally.faint >= ink * MIN_INK) return "faint";
      return tally.clear > 0 ? "cut" : tally.faint > 0 ? "faint" : "none";
    },
  };
}

