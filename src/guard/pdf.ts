import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { BoxIndex, inkIn, overlapShare, planRounds, type Box, type Ink, type Picture } from "./ink";
import { textEntries } from "./pdfStrings";
import { speaksToMachine } from "./instructions";
import { letterCount, shownIn } from "./text";
import { UnreadableFileError, type HiddenReason, type HiddenText, type Inspection, type LimitId, type SideText } from "./types";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const ASSETS = {
  cMapUrl: `${import.meta.env.BASE_URL}pdfjs/cmaps/`,
  standardFontDataUrl: `${import.meta.env.BASE_URL}pdfjs/standard_fonts/`,
  wasmUrl: `${import.meta.env.BASE_URL}pdfjs/wasm/`,
};
const MAX_PAGES = 30;
/** Pixels per PDF point. Fine enough that the strokes of small print fill at least one pixel. */
const SCALE = 3;
const MAX_SIDE = 5000;
const MAX_ROUNDS = 16;
/** In points on a page of ordinary size. Footnote marks in ordinary documents get down to about 4.2. */
const MIN_FONT_SIZE = 4;
/** Height of the largest letter of a text command. Small letters without a stem reach about half the font size. */
const MIN_LETTER_HEIGHT = 1.7;
/** From here on, letters are readable even if they are very pale, for example watermarks. */
const LARGE_FONT_SIZE = 24;
/** Short side of an A3 sheet. Viewers shrink larger pages, and the letters with them. */
const LARGEST_SHEET = 842;
/** Two prints of a letter that overlap this much, or start this close to each other (in letter sizes), are one letter for a reader. */
const TWIN_OVERLAP = 0.6;
const TWIN_DISTANCE = 0.15;
/** An outline thicker than this part of the letter size fills the letter and the gap to the next one. */
const MAX_OUTLINE = 0.25;
/** So few letters in tiny print, a footnote mark for example, are no message. */
const MAX_MARKS = 12;

const TEXT_OPS = new Set([
  pdfjs.OPS.showText, pdfjs.OPS.showSpacedText, pdfjs.OPS.nextLineShowText, pdfjs.OPS.nextLineSetSpacingShowText,
]);
const IMAGE_OPS = new Set([
  pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageMaskXObject,
  pdfjs.OPS.paintImageXObjectRepeat, pdfjs.OPS.paintSolidColorImageMask,
]);
const PATTERN_OPS = new Set([pdfjs.OPS.setFillColorN, pdfjs.OPS.setStrokeColorN]);
const SHAPE_OPS = new Set([pdfjs.OPS.constructPath, pdfjs.OPS.shadingFill]);

/** The parts of a pdf.js glyph this check uses. */
interface RawGlyph {
  readonly unicode: string;
  readonly fontChar: string;
  readonly width: number;
  readonly isSpace: boolean;
  /** False for letters the font has no shape for, most often spaces. */
  readonly isInFont?: boolean;
  readonly accent?: { readonly fontChar: string } | null;
  /** Only glyphs of Type 3 fonts have it. They are drawn by commands of their own. */
  readonly operatorListId?: string;
}

interface Placed {
  readonly box: Box;
  /** Start of the letter on its line, in pixels of the page. */
  readonly x: number;
  readonly y: number;
  /** Direction of the line, and the letter size in pixels. */
  readonly ux: number;
  readonly uy: number;
  readonly size: number;
  readonly advance: number;
}

interface Letter {
  readonly text: string;
  readonly op: number;
  placed: Placed | null;
  /** Thickness of its outline in letter sizes. */
  outline: number;
  reason: HiddenReason | null;
  /** Usual gap to the next letter in this line, in letter sizes. Headings are often set wide. */
  spacing: number;
}

interface OperatorList {
  readonly fnArray: readonly number[];
  readonly argsArray: readonly unknown[];
}

/** Spaces, control characters and icons from symbol fonts carry no words. */
const isBlank = ({ text }: Letter): boolean => /^[\s\p{Cc}\p{Co}]*$/u.test(text);
/** A letter without a name: programs that read the file get something meaningless. */
const isNameless = ({ text }: Letter): boolean => /\p{Co}/u.test(text);
/** Nobody can hide a message in punctuation, and thin dots, lines and dashes are easily taken for hidden. Letters in circles and Braille are letters. */
const isMinor = ({ text }: Letter): boolean => /^[\p{P}\p{S}]+$/u.test(text.normalize("NFKC")) && !/[\u2800-\u28FF\u{1F100}-\u{1F1FF}]/u.test(text);
const isDigit = ({ text }: Letter): boolean => /\p{N}/u.test(text);

/** Joined letters, which many programs spell out this way. */
const LIGATURE = /^(?:f?f[ijlt]?|t[tif]|[sc]t|th)$/i;

const isGlyph = (entry: unknown): entry is RawGlyph => typeof entry === "object" && entry !== null && "unicode" in entry;

function glyphsOf(list: OperatorList, op: number): readonly unknown[] {
  const args = list.argsArray[op] as readonly unknown[];
  return (args.find((argument) => Array.isArray(argument)) ?? []) as readonly unknown[];
}

/** A letter as it reaches the canvas. Letters of Type 3 fonts are small drawings, so only their number is known. */
interface Painted {
  readonly character: string | null;
  /** `unit` is the width of a glyph unit in letter sizes. */
  readonly place: (glyph: RawGlyph, unit: number) => Placed;
  outline: number;
}

interface Origin {
  readonly x: number;
  readonly y: number;
}

/**
 * Sits between pdf.js and the canvas. It notes where each letter is painted, and can lead the paint of chosen
 * text commands to a stencil while everything else, including the text position, goes on as usual.
 */
class PaintTracer {
  muted: ReadonlySet<number> = new Set();
  /** Commands that pdf.js leaves out altogether. */
  skipped: ReadonlySet<number> = new Set();
  stencil: CanvasRenderingContext2D | null = null;
  /** Called for every letter. */
  onLetter: ((op: number, letter: Painted) => void) | null = null;
  /** Called for every picture, with its area in pixels. */
  onPicture: ((area: number) => void) | null = null;

  #op = -1;
  #isText = false;
  #isType3 = false;
  #isPicture = false;
  #scales = 0;
  /** The letter painted last, to tell its outline from a letter of its own. */
  #last: { readonly mark: string; readonly letter: Painted } | null = null;
  /** Where the next letter goes if it is drawn as a shape, as for gradients. */
  #next: DOMMatrix | null = null;
  readonly #sizes = new Set<string>();
  readonly #groups = new WeakSet<HTMLCanvasElement>();
  /** Where the canvas of a context lies on the page. pdf.js draws transparency groups on canvases of their own. */
  readonly #origins = new WeakMap<CanvasRenderingContext2D, Origin>();
  /** pdf.js reads the position of the surrounding canvas right before it sets up the canvas of a group. */
  #lastRead: CanvasRenderingContext2D | null = null;

  /** For pdf.js, which asks before each command whether it should run. */
  readonly follow = (index: number, list: OperatorList): boolean => {
    this.#op = index;
    this.#isText = TEXT_OPS.has(list.fnArray[index]!);
    this.#isType3 = this.#isText && glyphsOf(list, index).some((entry) => isGlyph(entry) && entry.operatorListId !== undefined);
    this.#isPicture = IMAGE_OPS.has(list.fnArray[index]!);
    this.#scales = 0;
    this.#last = null;
    this.#next = null;
    return !this.skipped.has(index);
  };

  /** After the last command. */
  rest(): void {
    this.#isText = false;
    this.#isPicture = false;
  }

  #note(character: string | null, place: Painted["place"], mark: string): void {
    const letter: Painted = { character, place, outline: 0 };
    this.#last = { mark, letter };
    this.onLetter?.(this.#op, letter);
  }

  wrap(context: CanvasRenderingContext2D, isPage: boolean): CanvasRenderingContext2D {
    const tracer = this;
    const size = `${context.canvas.width}x${context.canvas.height}`;
    // Canvases made while a letter is drawn only prepare a part of it, unless they stand in for a whole group.
    if (this.#isText && !this.#sizes.has(size)) return context;
    this.#sizes.add(size);
    this.#groups.add(context.canvas);
    if (isPage) this.#origins.set(context, { x: 0, y: 0 });
    const target = context as unknown as Record<string, (...args: unknown[]) => unknown>;
    const getTransform = context.getTransform.bind(context);
    const replace = (name: string, make: (original: (...args: unknown[]) => unknown) => (...args: unknown[]) => unknown) => {
      target[name] = make(target[name]!.bind(context));
    };

    context.getTransform = () => {
      tracer.#lastRead = context;
      return getTransform();
    };
    for (const name of ["translate", "transform", "setTransform"]) {
      replace(name, (original) => (...args) => {
        const parent = tracer.#lastRead && tracer.#lastRead !== context ? tracer.#origins.get(tracer.#lastRead) : undefined;
        if (!tracer.#origins.has(context) && parent) {
          const isShifted = name === "translate";
          tracer.#origins.set(context, { x: parent.x - (isShifted ? Number(args[0]) : 0), y: parent.y - (isShifted ? Number(args[1]) : 0) });
        }
        return original(...args);
      });
    }
    // For Type 3 fonts pdf.js scales once for the command and then by the font size for each letter.
    replace("scale", (original) => (...args) => {
      const result = original(...args);
      const origin = tracer.#origins.get(context);
      if (!tracer.#isText || !origin) return result;
      if (tracer.#isType3 && args[0] === args[1] && (tracer.#scales += 1) > 1) {
        const matrix = getTransform();
        tracer.#note(null, (glyph, unit) => placeDrawing(matrix, glyph.width * unit, origin), "");
      } else if (tracer.#isType3) tracer.#scales = Math.max(1, tracer.#scales);
      // Letters with a gradient are drawn as shapes, each after a scale by the font size.
      else if ((tracer.#scales += 1) > 1 && args[0] === -Number(args[1])) tracer.#next = getTransform();
      return result;
    });

    for (const name of ["fillText", "strokeText", "fill", "stroke", "fillRect", "drawImage"]) {
      replace(name, (original) => (...args) => {
        const origin = tracer.#origins.get(context);
        if (tracer.#isPicture && name === "drawImage" && tracer.onPicture) {
          const { a, b, c, d } = getTransform();
          const [width, height] = args.length > 5 ? args.slice(7) : args.length > 3 ? args.slice(3) : [context.canvas.width, context.canvas.height];
          tracer.onPicture(Math.abs((a * d - b * c) * Number(width) * Number(height)));
        }
        // Laying the canvas of a group on another one draws nothing new.
        if (!tracer.#isText || !origin || tracer.#groups.has(args[0] as HTMLCanvasElement)) return original(...args);
        if (tracer.onLetter && !tracer.#isType3) {
          // A letter can be filled and then outlined. That is still one letter.
          const isOutline = name.startsWith("stroke");
          if (name.endsWith("Text")) {
            let x = Number(args[1]);
            // Usually one letter. Notes without a look of their own come as a whole line.
            for (const character of String(args[0])) {
              const placed = place(getTransform(), context, character, x, Number(args[2]), origin);
              const mark = `${character} ${placed.x} ${placed.y}`;
              if (!isOutline || mark !== tracer.#last?.mark) tracer.#note(character, () => placed, mark);
              if (isOutline) tracer.#last!.letter.outline = context.lineWidth / (fontSizeOf(context) || 1);
              x += context.measureText(character).width;
            }
          } else if (args[0] instanceof Path2D) {
            const matrix = tracer.#next;
            if (matrix) tracer.#note(null, (glyph, unit) => placeDrawing(matrix, glyph.width * unit, origin), "");
            if (isOutline && tracer.#last) tracer.#last.letter.outline = context.lineWidth;
            tracer.#next = null;
          }
        }
        if (!tracer.muted.has(tracer.#op)) return original(...args);
        if (tracer.stencil) tracer.#copy(name, args, context, getTransform(), origin);
        return undefined;
      });
    }
    return context;
  }

  #copy(name: string, args: unknown[], from: CanvasRenderingContext2D, matrix: DOMMatrix, { x, y }: Origin): void {
    const stencil = this.stencil!;
    stencil.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e + x, matrix.f + y);
    stencil.font = from.font;
    stencil.lineWidth = from.lineWidth;
    stencil.lineJoin = from.lineJoin;
    stencil.lineCap = from.lineCap;
    (stencil as unknown as Record<string, (...args: unknown[]) => void>)[name]!(...args);
  }
}

const fontSizeOf = (context: CanvasRenderingContext2D): number => Number.parseFloat(/([\d.]+)px/.exec(context.font)?.[1] ?? "0");

/** Letter size after a transform. The smaller of both directions counts, so text squeezed or slanted flat is small. */
const scaleOf = ({ a, b, c, d }: DOMMatrix): number => Math.abs(a * d - b * c) / (Math.max(Math.hypot(a, b), Math.hypot(c, d)) || 1);

function place(matrix: DOMMatrix, context: CanvasRenderingContext2D, character: string, x: number, y: number, origin: Origin): Placed {
  const { a, b, c, d, e, f } = matrix;
  const metrics = context.measureText(character);
  const corner = (dx: number, dy: number): [number, number] => [
    a * (x + dx) + c * (y + dy) + e + origin.x,
    b * (x + dx) + d * (y + dy) + f + origin.y,
  ];
  const corners = [
    corner(-metrics.actualBoundingBoxLeft, -metrics.actualBoundingBoxAscent),
    corner(metrics.actualBoundingBoxRight, -metrics.actualBoundingBoxAscent),
    corner(-metrics.actualBoundingBoxLeft, metrics.actualBoundingBoxDescent),
    corner(metrics.actualBoundingBoxRight, metrics.actualBoundingBoxDescent),
  ];
  const [startX, startY] = corner(0, 0);
  const across = Math.hypot(a, b) || 1;
  return {
    box: {
      left: Math.min(...corners.map(([px]) => px)),
      right: Math.max(...corners.map(([px]) => px)),
      top: Math.min(...corners.map(([, py]) => py)),
      bottom: Math.max(...corners.map(([, py]) => py)),
    },
    x: startX,
    y: startY,
    ux: a / across,
    uy: b / across,
    size: fontSizeOf(context) * scaleOf(matrix),
    advance: metrics.width * across,
  };
}

/** A letter that is drawn as a shape. `matrix` maps one unit to the font size, counted from the line upwards. */
function placeDrawing(matrix: DOMMatrix, width: number, origin: Origin): Placed {
  const { a, b, c, d, e, f } = matrix;
  const advance = Math.min(Math.max(width, 0.1), 2);
  const corners = [[0, -0.3], [advance, -0.3], [0, 1], [advance, 1]].map(([x, y]) => [a * x! + c * y! + e + origin.x, b * x! + d * y! + f + origin.y]);
  const across = Math.hypot(a, b) || 1;
  return {
    box: {
      left: Math.min(...corners.map(([x]) => x!)),
      right: Math.max(...corners.map(([x]) => x!)),
      top: Math.min(...corners.map(([, y]) => y!)),
      bottom: Math.max(...corners.map(([, y]) => y!)),
    },
    x: e + origin.x,
    y: f + origin.y,
    ux: a / across,
    uy: b / across,
    size: scaleOf(matrix),
    advance: advance * across,
  };
}

const INK_REASON: Record<Ink, HiddenReason | null> = { clear: null, faint: "low_contrast", cut: "clipped", none: "no_mark" };

interface PageResult {
  readonly lines: readonly string[];
  readonly hidden: readonly HiddenText[];
  readonly side: readonly SideText[];
  readonly limits: readonly LimitId[];
}

interface Drawing {
  readonly picture: Picture;
  readonly stencil: Picture;
  readonly list: OperatorList | null;
}

type PdfPage = pdfjs.PDFPageProxy;

function newCanvas(width: number, height: number, alpha: boolean): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d", { alpha, willReadFrequently: true })!;
}

/** Gives the browser a turn. Unlike a timer or a frame, this also works at full speed while the tab is in the background. */
const nextTurn = (): Promise<void> => new Promise((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    resolve();
  };
  port2.postMessage(null);
});

/** Draws the page. The text of `muted` commands goes to the stencil instead. */
async function draw(page: PdfPage, tracer: PaintTracer, muted: ReadonlySet<number>): Promise<Drawing> {
  const natural = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(SCALE, MAX_SIDE / Math.max(natural.width, natural.height)) });
  const width = Math.max(1, Math.floor(viewport.width));
  const height = Math.max(1, Math.floor(viewport.height));
  const context = newCanvas(width, height, false);
  const stencil = newCanvas(width, height, true);
  tracer.rest();
  tracer.wrap(context, true);
  tracer.muted = muted;
  tracer.stencil = stencil;
  let list: OperatorList | null = null;
  const task = page.render({
    canvas: context.canvas,
    viewport,
    operationsFilter: (index: number, operators: OperatorList) => {
      list = operators;
      return tracer.follow(index, operators);
    },
  } as unknown as Parameters<PdfPage["render"]>[0]);
  // pdf.js draws in animation frames, which stop as soon as the tab is hidden.
  (task as unknown as { _internalRenderTask: { _useRequestAnimationFrame: boolean } })._internalRenderTask._useRequestAnimationFrame = false;
  task.onContinue = (next: () => void) => void nextTurn().then(next);
  await task.promise;
  tracer.rest();
  const drawing = {
    picture: context.getImageData(0, 0, width, height),
    stencil: stencil.getImageData(0, 0, width, height),
    list,
  };
  context.canvas.width = context.canvas.height = stencil.canvas.width = stencil.canvas.height = 0;
  return drawing;
}

/** The parts of a pdf.js font this check uses. */
interface RawFont {
  readonly fontMatrix?: readonly number[];
  readonly charProcOperatorList?: { get(id: string): unknown };
}

/** From here on, a rendering mode adds letters to the clip instead of only painting them. */
const CLIP_MODE = 4;

/** Font and rendering mode of each text command. Like colours, they go back to the ones before at the end of a group. */
function textStates(list: OperatorList): { readonly fonts: ReadonlyMap<number, string>; readonly modes: ReadonlyMap<number, number> } {
  const { OPS } = pdfjs;
  const fonts = new Map<number, string>();
  const modes = new Map<number, number>();
  const stack: { font: string; mode: number }[] = [];
  let current = { font: "", mode: 0 };
  list.fnArray.forEach((fn, op) => {
    const args = (list.argsArray[op] ?? []) as readonly unknown[];
    if (fn === OPS.setFont) current = { ...current, font: String(args[0]) };
    else if (fn === OPS.setTextRenderingMode) current = { ...current, mode: Number(args[0]) };
    else if (fn === OPS.setGState) {
      const [name] = ((args[0] as [string, unknown][]).find(([key]) => key === "Font")?.[1] ?? []) as unknown[];
      if (name) current = { ...current, font: String(name) };
    }
    else if (fn === OPS.save || fn === OPS.paintFormXObjectBegin || fn === OPS.beginGroup || fn === OPS.beginAnnotation) stack.push(current);
    else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd || fn === OPS.endGroup || fn === OPS.endAnnotation) current = stack.pop() ?? current;
    else if (TEXT_OPS.has(fn)) {
      fonts.set(op, current.font);
      modes.set(op, current.mode);
    }
  });
  return { fonts, modes };
}

/** Turns one text command into letters. Spaces that only exist as a gap are added later, when the text is built. */
function lettersOf(op: number, glyphs: readonly unknown[], painted: readonly Painted[], font: RawFont | null): Letter[] {
  const raw = glyphs.filter(isGlyph);
  const letters = raw.map((glyph): Letter => ({ text: glyph.unicode, op, placed: null, outline: 0, reason: null, spacing: 0 }));
  const unit = font?.fontMatrix?.[0] ?? 0.001;
  let next = 0;
  for (const { character, place: locate, outline } of painted) {
    // An accent belongs to the letter before. Letters drawn as shapes come in order, except for those without a drawing.
    const found = raw.findIndex((glyph, index) => index >= next && (character !== null ? glyph.fontChar === character
      : glyph.operatorListId === undefined ? glyph.isInFont !== false : !font?.charProcOperatorList || Boolean(font.charProcOperatorList.get(glyph.operatorListId))));
    if (found === -1) continue;
    letters[found]!.placed = locate(raw[found]!, unit);
    letters[found]!.outline = outline;
    next = found + 1;
  }
  return letters;
}

const median = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** pdf.js separates words with a number when the file has no space there. */
function gapsOf(glyphs: readonly unknown[]): ReadonlySet<number> {
  const gaps = new Map<number, number>();
  let index = 0;
  for (const entry of glyphs) {
    if (isGlyph(entry)) index += 1;
    else if (typeof entry === "number") gaps.set(index, (gaps.get(index) ?? 0) - entry);
  }
  const usual = gaps.size > index / 2 ? Math.max(0, median([...gaps.values()])) : 0;
  return new Set([...gaps].filter(([, gap]) => gap > 170 + usual).map(([at]) => at));
}

type Break = "none" | "word" | "line";

/** Distance between two letters along the line and beside it, in letter sizes. */
function gapBetween(from: Placed, to: Placed): { readonly along: number; readonly beside: number } {
  const dx = to.x - (from.x + from.ux * from.advance);
  const dy = to.y - (from.y + from.uy * from.advance);
  const size = Math.max(from.size, to.size) || 1;
  return { along: (dx * from.ux + dy * from.uy) / size, beside: Math.abs(dy * from.ux - dx * from.uy) / size };
}

/** Finds lines that are set wide and notes the usual gap between their letters. */
function measureSpacing(letters: readonly Letter[]): void {
  let line: Letter[] = [];
  let gaps: number[] = [];
  const finish = () => {
    const usual = median(gaps);
    if (gaps.length >= 3 && usual > 0.08) for (const letter of line) letter.spacing = usual;
    line = [];
    gaps = [];
  };
  letters.forEach((letter, index) => {
    const before = letters[index - 1];
    const gap = before?.placed && letter.placed ? gapBetween(before.placed, letter.placed) : null;
    if (!gap || gap.beside > 0.5 || gap.along < -1.5 || gap.along > 1.5) finish();
    else if (!isBlank(before!) && !isBlank(letter)) gaps.push(gap.along);
    line.push(letter);
  });
  finish();
}

/** How a letter follows the one before it: in the same word, after a gap, or on another line. */
function breakBetween(previous: Letter, letter: Letter): Break {
  const from = previous.placed;
  const to = letter.placed;
  // Without a position there is nothing to compare. Separate commands count as separate words.
  if (!from || !to) return previous.op === letter.op ? "none" : "word";
  const { along, beside } = gapBetween(from, to);
  if (beside > 0.5 || along < -1.5) return "line";
  return along > 0.15 + Math.min(previous.spacing, letter.spacing) ? "word" : "none";
}

/** Builds text from letters in the order of the file. */
class TextBuilder {
  readonly lines: string[] = [];
  #line = "";
  #previous: Letter | null = null;
  #hasGap = false;

  constructor(private readonly gaps: ReadonlySet<Letter>) {}

  gap(): void {
    this.#hasGap = true;
  }

  add(letter: Letter): void {
    const kind = this.#previous ? breakBetween(this.#previous, letter) : "none";
    if (kind === "line") this.#endLine();
    else if (this.#line && (kind === "word" || this.#hasGap || !letter.placed && this.gaps.has(letter))) this.#line += " ";
    this.#line += letter.text;
    this.#previous = letter;
    this.#hasGap = false;
  }

  finish(): readonly string[] {
    this.#endLine();
    return this.lines;
  }

  #endLine(): void {
    if (this.#line) this.lines.push(this.#line);
    this.#line = "";
  }
}

function mostFrequent(reasons: readonly HiddenReason[]): HiddenReason {
  const counts = new Map<HiddenReason, number>();
  for (const reason of reasons) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
}

/** A pale or cut-off letter can still be read if the letters around it in the same word are clear. A digit cannot be guessed like that. */
function hasClearWord(letters: readonly Letter[], index: number, inks: ReadonlyMap<Letter, Ink>): boolean {
  if (isDigit(letters[index]!)) return false;
  let clear = 0;
  let other = 0;
  for (const step of [-1, 1]) {
    for (let at = index + step; Math.abs(at - index) <= 2 && letters[at]; at += step) {
      const [before, after] = step < 0 ? [letters[at]!, letters[at + 1]!] : [letters[at - 1]!, letters[at]!];
      if (isBlank(letters[at]!) || breakBetween(before, after) !== "none") break;
      if (inks.get(letters[at]!) === "clear") clear += 1;
      else other += 1;
    }
  }
  return clear > other;
}

/** Letters of one text command that stand on top of each other form a blot. Accents belong there. */
function isStacked(letters: readonly Letter[], index: number): boolean {
  const letter = letters[index]!;
  return [index - 1, index + 1].some((at) => {
    const other = letters[at];
    return other?.op === letter.op && other.placed && letter.placed && other.text !== letter.text
      && [other, letter].every(({ text }) => /^[\p{L}\p{N}]/u.test(text)) && overlapShare(other.placed.box, letter.placed.box) >= TWIN_OVERLAP;
  });
}

/** Text inside a pattern that fills an area. It belongs to a colour, not to the page, and still some programs read it. */
function patternTexts(list: OperatorList): string[] {
  return list.fnArray.flatMap((fn, op) => {
    const [kind, , nested] = PATTERN_OPS.has(fn) ? list.argsArray[op] as [unknown, unknown, OperatorList | undefined] : [];
    if (kind !== "TilingPattern" || !nested?.fnArray) return [];
    return nested.fnArray.flatMap((inner, at) => (TEXT_OPS.has(inner) ? [glyphsOf(nested, at).map((entry) => (isGlyph(entry) ? entry.unicode : "")).join("")] : []));
  });
}

/**
 * Browsers name some signs, for example hyphens, only in a replacement text. pdf.js marks where one starts, but
 * leaves out what it says. So each page takes the next list with the same length. Letters and digits are never
 * taken over: what is printed there could be something else.
 */
function namedSigns(list: OperatorList, replacements: (readonly string[])[]): ReadonlyMap<number, string> {
  const { OPS } = pdfjs;
  const groups: number[][] = [];
  const open: (number[] | null)[] = [];
  list.fnArray.forEach((fn, op) => {
    if (fn === OPS.beginMarkedContentProps) {
      const [tag, id] = list.argsArray[op] as [unknown, unknown];
      const group = tag === "Span" && id == null ? [] : null;
      if (group) groups.push(group);
      open.push(group);
    } else if (fn === OPS.beginMarkedContent) open.push(null);
    else if (fn === OPS.endMarkedContent) open.pop();
    else if (TEXT_OPS.has(fn)) open.at(-1)?.push(op);
  });
  const at = replacements.findIndex(({ length }) => length > 0 && length === groups.length);
  if (at === -1) return new Map();
  const [match] = replacements.splice(at, 1) as [readonly string[]];
  return new Map(groups.flatMap(([op, more], index) =>
    (op !== undefined && more === undefined && /^[\p{P}\p{S}]$/u.test(match[index]!) ? [[op, match[index]!] as const] : [])));
}

function hasBrokenPicture(page: PdfPage, list: OperatorList): boolean {
  return list.fnArray.some((fn, op) => {
    const id = IMAGE_OPS.has(fn) ? (list.argsArray[op] as readonly unknown[])[0] : null;
    if (typeof id !== "string") return false;
    const store = id.startsWith("g_") ? page.commonObjs : page.objs;
    return store.has(id) && !store.get(id);
  });
}

async function inspectPage(page: PdfPage, tracer: PaintTracer, replacements: (readonly string[])[]): Promise<PageResult> {
  const painted = new Map<number, Painted[]>();
  let pictureArea = 0;
  tracer.onLetter = (op, letter) => {
    const known = painted.get(op);
    if (known) known.push(letter);
    else painted.set(op, [letter]);
  };
  tracer.onPicture = (area) => { pictureArea += area; };
  const { picture: complete, list } = await draw(page, tracer, new Set());
  tracer.onLetter = null;
  tracer.onPicture = null;
  if (!list) return { lines: [], hidden: [], side: [], limits: [] };
  const limits = new Set<LimitId>();
  const { width, height } = complete;
  const natural = page.getViewport({ scale: 1 });
  /** Letter sizes in points, as if the page had an ordinary size. */
  const pixelsPerPoint = (width / natural.width) * Math.max(1, Math.min(natural.width, natural.height) / LARGEST_SHEET);

  const letters: Letter[] = [];
  const gaps = new Set<Letter>();
  const { fonts, modes } = textStates(list);
  const signs = namedSigns(list, replacements);
  /** At least half of the letter lies on the page. */
  const isOnPage = ({ left, right, top, bottom }: Box) => {
    const shown = Math.max(0, Math.min(right, width) - Math.max(left, 0)) * Math.max(0, Math.min(bottom, height) - Math.max(top, 0));
    return shown >= (right - left) * (bottom - top) * 0.5;
  };
  for (const [op, name] of fonts) {
    const glyphs = glyphsOf(list, op);
    const font = name && page.commonObjs.has(name) ? page.commonObjs.get(name) as RawFont | string : null;
    // Instead of a font it cannot use, pdf.js leaves a message, and texts without letters.
    if (typeof font === "string") limits.add("missing_parts");
    const own = lettersOf(op, glyphs, painted.get(op) ?? [], typeof font === "string" ? null : font);
    if (own.length === 1 && isNameless(own[0]!)) own[0] = { ...own[0]!, text: signs.get(op) ?? own[0]!.text };
    for (const index of gapsOf(glyphs)) if (own[index]) gaps.add(own[index]);
    own.forEach((letter, index) => {
      if (isBlank(letter)) return;
      if (!letter.placed) letter.reason = "not_rendered";
      else if (!isOnPage(letter.placed.box)) letter.reason = "off_canvas";
      else if (letter.placed.size / pixelsPerPoint < MIN_FONT_SIZE) letter.reason = "tiny_font";
      else if (isStacked(own, index)) letter.reason = "clipped";
    });
    letters.push(...own);
  }

  // Letters can also cut out what is painted next, a gradient for example. Then they show, although they were not painted.
  const cutters = new Set(letters.filter(({ op, placed }) => !placed && modes.get(op)! >= CLIP_MODE).map(({ op }) => op));
  if (cutters.size > 0) {
    tracer.skipped = cutters;
    const { picture } = await draw(page, tracer, new Set());
    tracer.skipped = new Set();
    if (picture.data.some((value, index) => Math.abs(value - complete.data[index]!) > 32)) {
      limits.add("effects");
      for (const letter of letters) if (cutters.has(letter.op)) letter.reason = null;
    }
  }

  const open = letters.filter((letter) => letter.placed && !letter.reason && !isBlank(letter));
  const isOpen = new Set(open);
  const byOp = new Map<number, Letter[]>();
  for (const letter of open) {
    const known = byOp.get(letter.op);
    if (known) known.push(letter);
    else byOp.set(letter.op, [letter]);
  }

  const inks = new Map<Letter, Ink>();
  const heights = new Map<number, number>();
  /** Draws the page without some text commands at a time and notes what became of the chosen letters. */
  const compare = async (groups: readonly { readonly ops: readonly number[]; readonly letters: readonly Letter[] }[]) => {
    const pieces = groups.map(({ ops }, id) => ({ id, boxes: ops.flatMap((op) => byOp.get(op)!.map(({ placed }) => placed!.box)) }));
    for (const round of planRounds(pieces, MAX_ROUNDS)) {
      const { picture, stencil } = await draw(page, tracer, new Set(round.flatMap((id) => groups[id]!.ops)));
      for (const id of round) {
        for (const letter of groups[id]!.letters) {
          const isLarge = letter.placed!.size / pixelsPerPoint >= LARGE_FONT_SIZE;
          const { ink, height: strokes } = inkIn({ ...letter.placed!, isLarge, isOutlined: letter.outline > 0 }, complete, picture, stencil);
          inks.set(letter, ink === "clear" && letter.outline > MAX_OUTLINE ? "cut" : ink);
          if (!isMinor(letter)) heights.set(letter.op, Math.max(heights.get(letter.op) ?? 0, strokes));
        }
      }
    }
  };
  await compare([...byOp].map(([op, own]) => ({ ops: [op], letters: own })));

  // Shadows and fake bold print a letter twice in the same place. Each print hides that the other was taken
  // away, so a pair without any ink of its own is compared once more with both gone. One of them is kept.
  const seen = new BoxIndex<Letter[]>();
  const pairs: Letter[][] = [];
  const isTwin = (letter: Letter, other: Letter): boolean => other.op !== letter.op && other.text === letter.text
    && (overlapShare(other.placed!.box, letter.placed!.box) >= TWIN_OVERLAP
      || Math.hypot(other.placed!.x - letter.placed!.x, other.placed!.y - letter.placed!.y) <= letter.placed!.size * TWIN_DISTANCE);
  for (const letter of open) {
    const { box } = letter.placed!;
    let pair: Letter[] | undefined;
    for (const { value } of seen.near(box)) if (isTwin(letter, value[0]!) || isTwin(letter, value.at(-1)!)) pair = value;
    if (pair) pair.push(letter);
    else pairs.push(pair = [letter]);
    seen.add(box, pair);
  }
  const paired = new Map<number, number>();
  for (const pair of pairs) if (pair.length > 1) for (const { op } of pair) paired.set(op, (paired.get(op) ?? 0) + 1);
  // Two different texts on top of each other can share a letter by chance. That is no second print.
  const isPrintedAgain = (pair: readonly Letter[]) => pair.length > 1
    && pair.every(({ op }) => paired.get(op)! * 2 >= byOp.get(op)!.length);
  const repeats = new Set<Letter>();
  const joined = new Map<string, { ops: readonly number[]; letters: Letter[] }>();
  /** Of two prints, the one with more clear letters stays, so that a line never mixes both. */
  const clearShare = new Map([...paired.keys()].map((op) => [op, byOp.get(op)!.filter((letter) => inks.get(letter) === "clear").length / byOp.get(op)!.length]));
  for (const pair of pairs.filter(isPrintedAgain)) {
    const kept = pair.reduce((best, letter) => (clearShare.get(letter.op)! > clearShare.get(best.op)! ? letter : best));
    for (const letter of pair) if (letter !== kept) repeats.add(letter);
    if (pair.some((letter) => inks.get(letter) === "clear")) {
      inks.set(kept, "clear");
      continue;
    }
    const ops = [...new Set(pair.map(({ op }) => op))];
    const group = joined.get(ops.join());
    if (group) group.letters.push(kept);
    else joined.set(ops.join(), { ops, letters: [kept] });
  }
  await compare([...joined.values()]);
  const kept = letters.filter((letter) => !repeats.has(letter));
  measureSpacing(kept);
  for (const [index, letter] of kept.entries()) {
    if (!isOpen.has(letter)) continue;
    const ink = inks.get(letter) ?? "none";
    if (ink === "clear" && !isMinor(letter) && heights.get(letter.op)! / pixelsPerPoint < MIN_LETTER_HEIGHT) letter.reason = "tiny_font";
    else letter.reason = ink !== "none" && ink !== "clear" && hasClearWord(kept, index, inks) ? null : INK_REASON[ink];
  }

  // A word can have letters no program can name, for example in small capitals. Icons stand apart from the text.
  const isInside = (index: number) => {
    const [before, letter, after] = [kept[index - 1], kept[index]!, kept[index + 1]];
    const isJoined = (from: Letter, to: Letter) => [from, to].every(({ text }) => /[\p{L}\p{Co}]/u.test(text)) && breakBetween(from, to) === "none";
    if (before && isJoined(before, letter) || after && isJoined(letter, after)) return true;
    // The letter itself may have no position. Then its neighbours leave a gap as wide as one letter.
    if (!before?.placed || !after?.placed || isBlank(before) || isBlank(after)) return false;
    const { along, beside } = gapBetween(before.placed, after.placed);
    return beside < 0.1 && along > 0 && along < 0.8;
  };

  const visible = new TextBuilder(gaps);
  const hidden: HiddenText[] = [];
  let run: { op: number; reasons: HiddenReason[]; text: TextBuilder } | null = null;
  const marks: string[] = [];
  const endRun = () => {
    if (!run) return;
    const reason = mostFrequent(run.reasons);
    const text = run.text.finish().join(" ");
    if (reason === "tiny_font" && letterCount(text) <= 2) marks.push(text);
    else hidden.push({ reason, text });
    run = null;
  };
  let unpainted = 0;
  let count = 0;
  let shown = 0;
  kept.forEach((letter, index) => {
    if (isBlank(letter)) {
      if (isNameless(letter) && isInside(index)) {
        limits.add("missing_parts");
        visible.add({ ...letter, text: "\uFFFD" });
        return;
      }
      visible.gap();
      run?.text.gap();
      return;
    }
    if (isMinor(letter)) {
      (run?.text ?? visible).add(letter);
      return;
    }
    count += 1;
    if (!letter.reason) {
      endRun();
      visible.add(letter);
      shown += 1;
      return;
    }
    if (letter.reason === "not_rendered") unpainted += 1;
    if (run && run.op !== letter.op && run.reasons.at(-1) !== letter.reason) endRun();
    run ??= { op: letter.op, reasons: [], text: new TextBuilder(gaps) };
    run.op = letter.op;
    run.reasons.push(letter.reason);
    run.text.add(letter);
    visible.gap();
  });
  endRun();
  if (letterCount(marks.join("")) > MAX_MARKS) hidden.push({ reason: "tiny_font", text: marks.join(" ") });

  const patterns = patternTexts(list);
  if (patterns.length > 0) limits.add("effects");
  if (hasBrokenPicture(page, list)) limits.add("missing_parts");
  const pictureShare = pictureArea / (width * height);
  const shapes = list.fnArray.filter((fn) => SHAPE_OPS.has(fn)).length;
  if (list.fnArray.some((fn) => IMAGE_OPS.has(fn)) && unpainted > 0 && unpainted >= count * 0.9) limits.add("scan");
  // A page with a photo still has some words. A scan, or letters turned into shapes, has none.
  else if (pictureShare >= 0.4 && shown < 100 || shown === 0 && (pictureShare >= 0.1 || shapes >= 20)) limits.add("pictures");
  return { lines: visible.finish(), hidden, side: patterns.map((text) => ({ place: "Pattern", text })), limits: [...limits] };
}

function outlineTitles(items: readonly { title?: string; items?: unknown }[] | null): string[] {
  return (items ?? []).flatMap((item) => [item.title ?? "", ...outlineTitles((item.items ?? []) as { title?: string; items?: unknown }[])]).filter(Boolean);
}

/** Longer than the name of any program, so it says something else. */
const isUnusual = (text: unknown): boolean => typeof text === "string" && (text.length > 100 || text.split(/\s+/).length > 10 || speaksToMachine(text));

async function sideTexts(pdf: pdfjs.PDFDocumentProxy): Promise<SideText[]> {
  const found: SideText[] = [];
  const add = (place: string, text: unknown) => {
    if (typeof text === "string" && text.trim()) found.push({ place, text: text.trim() });
  };
  const { info, metadata } = await pdf.getMetadata();
  const own = info as Record<string, unknown>;
  for (const key of ["Title", "Author", "Subject", "Keywords"]) add(key, own[key]);
  for (const key of ["Creator", "Producer"]) if (isUnusual(own[key])) add(key, own[key]);
  for (const [key, value] of Object.entries((own.Custom ?? {}) as Record<string, unknown>)) add(key, value);
  for (const [key, value] of metadata ?? []) add(`XMP ${key}`, Array.isArray(value) ? value.join(", ") : value);
  // The same facts can be written as attributes, which pdf.js leaves out.
  const raw = (metadata as { getRaw?(): string } | null)?.getRaw?.() ?? "";
  for (const { attributes } of raw ? new DOMParser().parseFromString(raw, "text/xml").querySelectorAll("*") : []) {
    for (const { name, value } of attributes) if (!/^(?:xmlns|xml:|rdf:|stEvt:|stRef:)/i.test(name) && isUnusual(value)) add(`XMP ${name}`, value);
  }
  for (const title of outlineTitles(await pdf.getOutline())) add("Bookmark", title);
  for (const [name, file] of (await pdf.getAttachments()) ?? new Map<string, { description?: string }>()) {
    add("Attachment", [name, file?.description].filter(Boolean).join(": "));
  }
  return found;
}

/** Texts of notes, form fields and links on a page. */
async function annotationTexts(page: PdfPage): Promise<SideText[]> {
  const texts = (await page.getAnnotations()).flatMap((annotation): unknown[] => [
    annotation.contentsObj?.str, annotation.alternativeText, annotation.fieldValue, annotation.defaultFieldValue, annotation.richText?.str,
    // The choices of an ordinary list are many and say nothing.
    ...(annotation.options ?? []).map(({ displayValue }: { displayValue?: unknown }) => (isUnusual(displayValue) ? displayValue : null)),
    isUnusual(annotation.titleObj?.str) ? annotation.titleObj.str : null,
    isUnusual(decodeUrl(annotation.url ?? annotation.unsafeUrl)) ? decodeUrl(annotation.url ?? annotation.unsafeUrl) : null,
  ]);
  return texts.filter((text): text is string => typeof text === "string" && Boolean(text.trim())).map((text) => ({ place: "Annotation", text: text.trim() }));
}

function decodeUrl(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    return decodeURIComponent(url).replace(/[+_]/g, " ");
  } catch {
    return url;
  }
}

/** Some programs give replacements for single letters or words. Compares them with what is printed. */
function judgeReplacements(replacements: readonly string[], visibleText: string): { readonly unseen: string; readonly isOpen: boolean } {
  const isFound = shownIn(visibleText);
  // Some programs write Arabic and Hebrew letters from left to right.
  const isShown = (text: string) => isFound(text) || isFound([...text].reverse().join(""));
  // A changed number is short, and its digits often stand somewhere else as well.
  const isPrinted = (text: string) => isShown(text) && (!/\p{N}/u.test(text) || letterCount(text) > 6 || visibleText.includes(text));
  const unseen = replacements.filter((text) => !isPrinted(text)).join(" ");
  const letters = replacements.filter((text) => letterCount(text) <= 3 && !LIGATURE.test(text));
  const words = replacements.filter((text) => letterCount(text) > 3);
  return {
    // A wrong character for a single letter is a flaw of the program and no message.
    unseen: letterCount(unseen) >= 3 || /\p{N}/u.test(unseen) ? unseen : "",
    isOpen: letterCount(letters.join("")) >= 12 && !isShown(letters.join("")) || words.length >= 3 && !isShown(words.join("")),
  };
}

export async function inspectPdf(data: ArrayBuffer): Promise<Inspection> {
  const tracer = new PaintTracer();
  class TracedCanvasFactory {
    create(width: number, height: number) {
      const context = tracer.wrap(newCanvas(width, height, true), false);
      return { canvas: context.canvas, context };
    }
    /** The page's own canvas, already prepared by `draw`. A canvas always returns the same context. */
    getNoAlphaContext(canvas: HTMLCanvasElement) {
      return canvas.getContext("2d")!;
    }
    reset(entry: { canvas: HTMLCanvasElement }, width: number, height: number) {
      entry.canvas.width = width;
      entry.canvas.height = height;
    }
    destroy(entry: { canvas: HTMLCanvasElement | null; context: CanvasRenderingContext2D | null }) {
      if (entry.canvas) entry.canvas.width = entry.canvas.height = 0;
      entry.canvas = null;
      entry.context = null;
    }
  }
  /** pdf.js would only leave out the letters or pictures it lacks a file for. A page like that says nothing about the CV. */
  let isOffline = false;
  class WatchedDataFactory {
    async fetch({ kind, filename }: { kind: keyof typeof ASSETS; filename: string }): Promise<Uint8Array> {
      try {
        const response = await fetch(`${ASSETS[kind]}${filename}`);
        if (!response.ok) throw new Error(`${filename}: ${response.status}`);
        return new Uint8Array(await response.arrayBuffer());
      } catch (error) {
        isOffline = true;
        throw error;
      }
    }
  }
  // pdf.js takes the data over, so the raw file is searched first.
  const raw = await textEntries(data);
  const replacements = [...raw.replacements];
  const task = pdfjs.getDocument({
    data,
    CanvasFactory: TracedCanvasFactory,
    BinaryDataFactory: WatchedDataFactory,
    useWorkerFetch: false,
    disableWorkerRendering: true,
    ...ASSETS,
    cMapPacked: true,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  } as Parameters<typeof pdfjs.getDocument>[0]);
  const asProblem = (error: Error): never => {
    if (error.name === "PasswordException") throw new UnreadableFileError("password");
    // Everything else at this point comes from the program: its second file could not be loaded.
    throw new UnreadableFileError(/^(?:InvalidPDF|Format|UnknownError|Missing|XRef)/.test(error.name) ? "damaged" : "not_loaded");
  };
  try {
    const pdf = await task.promise.catch(asProblem);
    const lines: string[] = [];
    const hidden: HiddenText[] = [];
    const limits = new Set<LimitId>();
    const side = await sideTexts(pdf);
    if (pdf.numPages > MAX_PAGES) limits.add("too_many_pages");
    for (let number = 1; number <= Math.min(pdf.numPages, MAX_PAGES); number += 1) {
      const page = await pdf.getPage(number).catch(() => { throw new UnreadableFileError("damaged"); });
      const result = await inspectPage(page, tracer, replacements);
      if (isOffline) throw new UnreadableFileError("not_loaded");
      lines.push(...result.lines);
      hidden.push(...result.hidden);
      side.push(...result.side, ...await annotationTexts(page));
      for (const limit of result.limits) limits.add(limit);
      page.cleanup();
    }
    if (raw.isProtected) limits.add("protected");
    if (raw.isIncomplete) limits.add("missing_parts");
    const visibleText = lines.join("\n");
    if (letterCount(visibleText) === 0 && !limits.has("scan")) limits.add("pictures");
    for (const { key, text } of raw.entries) if (key === "Alt") side.push({ place: "Description", text });
    const { unseen, isOpen } = judgeReplacements(raw.entries.filter(({ key }) => key === "ActualText").map(({ text }) => text), visibleText);
    if (unseen) hidden.push({ reason: "replaced", text: unseen });
    if (isOpen) limits.add("replacements");
    const known = new Set<string>();
    const isNew = ({ text }: SideText) => !known.has(text) && Boolean(known.add(text));
    return { kind: "pdf", visibleText, hidden, side: side.filter(isNew), limits: [...limits] };
  } finally {
    await task.destroy();
  }
}
