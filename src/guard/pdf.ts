import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { BoxIndex, inkIn, overlapShare, planRounds, type Box, type Ink, type Picture } from "./ink";
import { ReplacementCheck, textEntries, type DrawnPart } from "./pdfStrings";
import { speaksToMachine } from "./instructions";
import { letterCount } from "./text";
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
/** Letters of nearly the same size. The large ones behind a heading are no second print of it. */
const SAME_SIZE = 0.8;
/** Closer than this, in letter sizes, is the same place. Even the tightest double letters are further apart. */
const SAME_PLACE = 0.05;
/** A sign that overlaps a letter this much may cover it. */
const COVER = 0.3;
/** From this gap on, two words on the same line are cells of a table, in letter sizes. */
const CELL_GAP = 1.5;
/** From this part of its own width on, the same letter once more is the next one in the word, as in "ll". */
const NEXT_LETTER = 2 / 3;
/** An outline thicker than this part of the letter size fills the letter and the gap to the next one. */
const MAX_OUTLINE = 0.25;
/** Footnote marks stand at least this much higher than the line, in letter sizes. */
const MIN_RAISE = 0.25;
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
  text: string;
  readonly op: number;
  /** Which of the letters painted by its command it is. */
  nth: number;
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
const isBlank = ({ text }: Letter): boolean => /^[\s\p{Cc}\p{Co}\uFFFD]*$/u.test(text);
/** A letter without a name: programs that read the file get something meaningless. */
const isNameless = ({ text }: Letter): boolean => /[\p{Co}\uFFFD]/u.test(text);
/** Nobody can hide a message in punctuation, and thin dots, lines and dashes are easily taken for hidden. Letters in circles and Braille are letters. */
const isMinor = ({ text }: Letter): boolean => /^[\p{P}\p{S}]+$/u.test(text.normalize("NFKC")) && !/[\u2800-\u28FF\u{1F100}-\u{1F1FF}]/u.test(text);
const isDigit = ({ text }: Letter): boolean => /\p{N}/u.test(text);

const isGlyph = (entry: unknown): entry is RawGlyph => typeof entry === "object" && entry !== null && "unicode" in entry;

function glyphsOf(list: OperatorList, op: number): readonly unknown[] {
  const args = list.argsArray[op] as readonly unknown[];
  return (args.find((argument) => Array.isArray(argument)) ?? []) as readonly unknown[];
}

const nameOf = ({ op, nth }: Pick<Letter, "op" | "nth">): string => `${op} ${nth}`;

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
  /** Whole commands by their number, and single letters by their name from `nameOf`. */
  muted: ReadonlySet<number | string> = new Set();
  /** Commands that pdf.js leaves out altogether. */
  skipped: ReadonlySet<number> = new Set();
  stencil: CanvasRenderingContext2D | null = null;
  /** Called for every letter. */
  onLetter: ((op: number, letter: Painted) => void) | null = null;
  /** Called for every picture, with its area in pixels. */
  onPicture: ((area: number) => void) | null = null;

  #op = -1;
  #count = 0;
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
    this.#count = 0;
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
    this.#count += 1;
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
        if (!tracer.#isType3) {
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
        if (!tracer.muted.has(tracer.#op) && !tracer.muted.has(nameOf({ op: tracer.#op, nth: tracer.#count - 1 }))) return original(...args);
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

/** Draws the page. The text of `muted` goes to the stencil instead. */
async function draw(page: PdfPage, tracer: PaintTracer, muted: PaintTracer["muted"]): Promise<Drawing> {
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

/** Some fonts name joined letters by the one sign they are. Nobody searches for that. */
const spelledOut = (text: string): string => text.replace(/[\uFB00-\uFB06]/g, (sign) => sign.normalize("NFKC"));

/** Turns one text command into letters. Spaces that only exist as a gap are added later, when the text is built. */
function lettersOf(op: number, glyphs: readonly unknown[], painted: readonly Painted[], font: RawFont | null): Letter[] {
  const raw = glyphs.filter(isGlyph);
  const letters = raw.map((glyph): Letter => ({ text: spelledOut(glyph.unicode), op, nth: -1, placed: null, outline: 0, reason: null, spacing: 0 }));
  const unit = font?.fontMatrix?.[0] ?? 0.001;
  let next = 0;
  for (const [nth, { character, place: locate, outline }] of painted.entries()) {
    // An accent belongs to the letter before. Letters drawn as shapes come in order, except for those without a drawing.
    const found = raw.findIndex((glyph, index) => index >= next && (character !== null ? glyph.fontChar === character
      : glyph.operatorListId === undefined ? glyph.isInFont !== false : !font?.charProcOperatorList || Boolean(font.charProcOperatorList.get(glyph.operatorListId))));
    if (found === -1) continue;
    letters[found]!.placed = locate(raw[found]!, unit);
    letters[found]!.outline = outline;
    letters[found]!.nth = nth;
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

/** The most room between two figures of one number, in letter sizes. */
const MAX_FIGURE_GAP = 0.6;
/** The same for a number that is set wide. */
const MAX_WIDE_GAP = 1.5;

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

/** Browsers print a space for a soft hyphen they do not need, and then go on in the same place. On the page that is no gap. */
function isJoined(previous: Letter | null, letter: Letter): boolean {
  if (!previous?.placed || !letter.placed) return false;
  const { along, beside } = gapBetween(previous.placed, letter.placed);
  return beside < SAME_PLACE && Math.abs(along - Math.min(previous.spacing, letter.spacing)) < SAME_PLACE;
}

/** Builds text from letters in the order of the file. */
class TextBuilder {
  readonly lines: string[] = [];
  #line = "";
  #previous: Letter | null = null;
  #hasBlank = false;
  #hasGap = false;

  constructor(private readonly gaps: ReadonlySet<Letter>) {}

  gap(): void {
    this.#hasGap = true;
  }

  /** A space in the file. Most of them leave a gap on the page, too. */
  blank(): void {
    this.#hasBlank = true;
  }

  add(letter: Letter): void {
    const kind = this.#previous ? breakBetween(this.#previous, letter) : "none";
    const hasGap = this.#hasGap || this.#hasBlank && !isJoined(this.#previous, letter);
    if (kind === "line") this.#endLine();
    else if (this.#line && (kind === "word" || hasGap || !letter.placed && this.gaps.has(letter))) this.#line += " ";
    this.#line += letter.text;
    this.#previous = letter;
    this.#hasBlank = false;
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

const isSameSize = (one: Placed, other: Placed): boolean => Math.min(one.size, other.size) >= Math.max(one.size, other.size) * SAME_SIZE;

/** Way from one letter to the start of another one, in pixels. */
const wayTo = (from: Letter, to: Letter): readonly [number, number] => [to.placed!.x - from.placed!.x, to.placed!.y - from.placed!.y];

/** Distance between two letters if a reader takes them for one letter printed twice. */
function twinDistance(letter: Letter, other: Letter, isNext: boolean): number | null {
  const [from, to] = [other.placed!, letter.placed!];
  const [dx, dy] = wayTo(other, letter);
  if (other.text !== letter.text || !isSameSize(from, to) || isNext && Math.hypot(dx, dy) > to.size * SAME_PLACE) return null;
  if (Math.abs(dx * from.ux + dy * from.uy) > from.advance * NEXT_LETTER) return null;
  const distance = Math.hypot(dx, dy);
  return distance <= to.size * TWIN_DISTANCE || overlapShare(from.box, to.box) >= TWIN_OVERLAP ? distance : null;
}

/** Groups letters that are printed again in the same place. Most letters stay alone. */
function groupPrints(letters: readonly Letter[]): Iterable<readonly Letter[]> {
  const places = new Map(letters.map((letter, index) => [letter, index]));
  const groups = new Map<Letter, Letter[]>();
  const twins = new Map<Letter, Letter>();
  const seen = new BoxIndex<Letter>();
  const join = (letter: Letter, twin: Letter | undefined) => {
    const group = twin ? groups.get(twin)! : [];
    group.push(letter);
    groups.set(letter, group);
    if (twin) twins.set(letter, twin);
  };
  /** Where a letter next to this one has a twin, this one has its twin next to that. Alone, a narrow letter may be too far away. */
  const besideTwin = (index: number, step: 1 | -1): Letter | undefined => {
    const letter = letters[index]!;
    const neighbour = letters[index - step];
    const twin = neighbour && twins.get(neighbour);
    const other = twin && letters[places.get(twin)! + step];
    if (!other || other.op === letter.op || other.text !== letter.text) return undefined;
    const [ax, ay] = wayTo(twin, neighbour);
    const [bx, by] = wayTo(other, letter);
    return Math.hypot(bx - ax, by - ay) < letter.placed!.size * 0.05 ? other : undefined;
  };
  letters.forEach((letter, index) => {
    const { box } = letter.placed!;
    let twin = besideTwin(index, 1);
    if (!twin) {
      let nearest = Infinity;
      for (const { value } of seen.near(box)) {
        const distance = twinDistance(letter, value, value.op === letter.op && value === letters[index - 1]) ?? Infinity;
        if (distance < nearest) [twin, nearest] = [value, distance];
      }
    }
    join(letter, twin);
    seen.add(box, letter);
  });
  for (let index = letters.length - 1; index >= 0; index -= 1) {
    const letter = letters[index]!;
    const twin = groups.get(letter)!.length === 1 ? besideTwin(index, -1) : undefined;
    if (twin) join(letter, twin);
  }
  return new Set(groups.values());
}

/** The piece of a line that each letter belongs to, in the order of the file. */
function linePieces(letters: readonly Letter[]): ReadonlyMap<Letter, readonly Letter[]> {
  const pieces = new Map<Letter, Letter[]>();
  letters.forEach((letter, index) => {
    const before = letters[index - 1];
    const piece = before && breakBetween(before, letter) !== "line" ? pieces.get(before)! : [];
    piece.push(letter);
    pieces.set(letter, piece);
  });
  return pieces;
}

interface Cells {
  readonly isStart: (index: number) => boolean;
  /** Whether the cell at `to` comes after the one that has `from`. */
  readonly isNext: (from: number, to: number) => boolean;
}

/** The cells of tables and all other lines, one column after the other. */
function columnOrder(text: readonly Letter[], isLineStart: (index: number) => boolean): Cells {
  const isStart = (index: number) => isLineStart(index) || gapBetween(text[index - 1]!.placed!, text[index]!.placed!).along > CELL_GAP;
  const starts = text.flatMap((_, index) => (isStart(index) ? [index] : []));
  const isWholeLine = (start: number) => isLineStart(start) && isLineStart(starts[starts.indexOf(start) + 1] ?? text.length);
  /** Way across if two cells stand in different columns, and otherwise 0. */
  const across = (from: number, to: number) => {
    const [dx] = wayTo(text[from]!, text[to]!);
    return Math.abs(dx) > text[to]!.placed!.size / 2 ? dx : 0;
  };
  const cells = [...starts].sort((a, b) => across(b, a) || wayTo(text[b]!, text[a]!)[1]);
  const isNext = (from: number, to: number) => {
    const start = Math.max(...starts.filter((index) => index <= from));
    const between = cells.slice(cells.indexOf(start) + 1, cells.indexOf(to));
    // Headings between the rows can be left out.
    return cells.indexOf(to) > cells.indexOf(start) && (between.length === 0 || across(start, to) === 0 && between.every(isWholeLine));
  };
  return { isStart, isNext };
}

/** A piece of the text that the file prints again, from its first to its last place there. */
interface Repeat {
  readonly first: number;
  last: number;
  readonly letters: Letter[];
}

/**
 * Finds second prints that spell something else than the text they repeat. Fake bold and shadows stand right before or after
 * the first print in the file, or repeat whole lines or cells in their order. Words picked from different places are a message.
 */
function strayRepeats(letters: readonly Letter[], firsts: ReadonlyMap<Letter, Letter>): { readonly strays: readonly Letter[]; readonly isUnclear: boolean } {
  const printed = letters.filter((letter) => !firsts.has(letter));
  const text = printed.filter((letter) => !isMinor(letter));
  const places = new Map(text.map((letter, index) => [letter, index]));
  const again = new Set(firsts.values());
  const isLineStart = (index: number) => !text[index - 1] || !text[index] || breakBetween(text[index - 1]!, text[index]!) === "line";
  /** Inside a number, which half of it would change. Digits that are each printed twice in a row are only fake bold. */
  const isInNumber = (index: number) => {
    const [from, to] = [text[index - 1], text[index]];
    if (![from, to].every((letter) => letter && /\p{Nd}/u.test(letter.text))) return false;
    const number = printed.slice(printed.indexOf(from!), printed.indexOf(to!) + 1);
    const isEachAgain = again.has(from!) && again.has(to!) && letters.indexOf(to!) - letters.indexOf(from!) >= number.length;
    return !isEachAgain && isSameSize(from!.placed!, to!.placed!)
      && number.every((letter, at) => /[\p{Nd}.,]/u.test(letter.text) && (at === 0 || breakBetween(number[at - 1]!, letter) === "none"));
  };
  const cells = columnOrder(text, isLineStart);

  const strays: Letter[] = [];
  let isUnclear = false;
  /** The pieces that the file has repeated since it last printed something new. */
  let pieces: Repeat[] = [];
  /** Place of the letter of the text itself that the file printed last. */
  let written = -1;
  const isWhole = ({ first, last }: Repeat, isStart: (index: number) => boolean) => isStart(first) && isStart(last + 1);
  const isTolerated = () => {
    if (pieces.some(({ first, last }) => isInNumber(first) || isInNumber(last + 1))) return false;
    const others = pieces.filter(({ first, last }) => first > written + 1 || last < written);
    if (others.length === 0) return true;
    // In the middle of a line, a word from elsewhere changes what the line says.
    if (!isLineStart(written + 1)) return false;
    // The shadows of all headings can follow after the page, in the same order and more than once.
    const isInOrder = (isNext: (before: Repeat, piece: Repeat) => boolean) =>
      others.every((piece, index) => index === 0 || piece.first === others[0]!.first || isNext(others[index - 1]!, piece));
    if (others.every((piece) => isWhole(piece, isLineStart)) && isInOrder((before, piece) => piece.first >= before.first)) return true;
    if (others.every((piece) => isWhole(piece, cells.isStart))) {
      if (isInOrder((before, piece) => cells.isNext(before.last, piece.first))) return true;
      // The whole page once more in an order of its own. It has nothing new, but its lines can belong together in another way.
      if (new Set(pieces.flatMap((piece) => piece.letters.map((letter) => firsts.get(letter)))).size === text.length) return (isUnclear = true);
    }
    // One bold word, printed again after its line.
    let line = written;
    while (!isLineStart(line)) line -= 1;
    return pieces.length === 1 && pieces[0]!.first >= line && pieces[0]!.last <= written;
  };
  const endRepeats = () => {
    // A message can contain the word that was printed right before it, so its words are judged together.
    if (!isTolerated()) strays.push(...pieces.flatMap((piece) => piece.letters));
    pieces = [];
  };
  for (const letter of letters) {
    if (isMinor(letter)) continue;
    const place = places.get(firsts.get(letter) ?? letter)!;
    const piece = pieces.at(-1);
    if (!firsts.has(letter)) {
      endRepeats();
      written = place;
    } else if (piece && place === piece.last + 1) {
      piece.letters.push(letter);
      piece.last = place;
    } else pieces.push({ first: place, last: place, letters: [letter] });
  }
  endRepeats();
  return { strays, isUnclear };
}

/**
 * Letters of one text command are taken away together, so that does not show what they do to each other. Different letters
 * in one place form a blot. Signs such as blocks can cover a letter, or only strike it through. Accents belong on a letter.
 */
function crowdedIn(own: readonly Letter[]): { readonly stacked: ReadonlySet<Letter>; readonly covered: ReadonlySet<Letter>; readonly isUnclear: boolean } {
  const placed = own.filter((letter) => letter.placed);
  const index = new BoxIndex<Letter>();
  for (const letter of placed) index.add(letter.placed!.box, letter);
  const isWritten = ({ text }: Letter) => /^[\p{L}\p{N}]/u.test(text);
  const crowded = (minimum: number, isOther: (other: Letter) => boolean) => new Set(placed.filter((letter) => isWritten(letter)
    && [...index.near(letter.placed!.box)].some(({ box, value }) => value.text !== letter.text && isOther(value) && overlapShare(box, letter.placed!.box) >= minimum)));
  return { stacked: crowded(TWIN_OVERLAP, isWritten), covered: crowded(COVER, () => true), isUnclear: index.isFull };
}

/** Text inside a pattern that fills an area. It belongs to a colour, not to the page, and still some programs read it. */
function patternTexts(list: OperatorList): string[] {
  return list.fnArray.flatMap((fn, op) => {
    const [kind, , nested] = PATTERN_OPS.has(fn) ? list.argsArray[op] as [unknown, unknown, OperatorList | undefined] : [];
    if (kind !== "TilingPattern" || !nested?.fnArray) return [];
    return nested.fnArray.flatMap((inner, at) => (TEXT_OPS.has(inner) ? [glyphsOf(nested, at).map((entry) => (isGlyph(entry) ? entry.unicode : "")).join("")] : []));
  });
}

/** Figures that stand so far from the one before them that they are no part of the same number. */
function farFigures(letters: readonly Letter[]): ReadonlySet<Letter> {
  /** The gaps in each number. */
  const numbers: { letter: Letter; along: number; beside: number }[][] = [[]];
  for (const [index, letter] of letters.entries()) {
    const before = letters[index - 1];
    if (before?.placed && letter.placed && isDigit(before) && isDigit(letter)) numbers.at(-1)!.push({ letter, ...gapBetween(before.placed, letter.placed) });
    else numbers.push([]);
  }
  // Some numbers are set wide, or from top to bottom. Then all their gaps are the same, and none is large.
  const isEven = (gaps: readonly number[]) => Math.max(...gaps) - Math.min(...gaps) < 0.2 && gaps.every((gap) => Math.abs(gap) < MAX_WIDE_GAP);
  return new Set(numbers.flatMap((pairs) => {
    const far = pairs.filter(({ along, beside }) => beside > 0.5 || Math.abs(along) > MAX_FIGURE_GAP);
    const isWide = pairs.length > 1 && far.length === pairs.length && isEven(pairs.map(({ along }) => along)) && isEven(pairs.map(({ beside }) => beside));
    return isWide ? [] : far.map(({ letter }) => letter);
  }));
}

/** The marked parts of a page: first those of the page itself, then those of each form or note on it, in the order they start. */
function drawnParts(list: OperatorList, byOp: ReadonlyMap<number, readonly Letter[]>): DrawnPart[][] {
  const { OPS } = pdfjs;
  const all = [...byOp.values()].flat().filter((letter) => !isBlank(letter));
  const places = new Map(all.map((letter, index) => [letter, index]));
  const isBullet = (letters: readonly Letter[]) => {
    const [sign, more] = letters.filter((letter) => !isBlank(letter));
    if (!sign || more || isDigit(sign)) return false;
    const [before, after] = [all[places.get(sign)! - 1], all[places.get(sign)! + 1]];
    return (!before || breakBetween(before, sign) === "line") && (!after || breakBetween(sign, after) !== "none");
  };
  const newLevel = () => ({ parts: [] as { tag: string; letters: Letter[] }[], open: [] as Letter[][] });
  const levels = [newLevel()];
  const found = [levels[0]!.parts];
  list.fnArray.forEach((fn, op) => {
    const { parts, open } = levels.at(-1)!;
    if (fn === OPS.paintFormXObjectBegin || fn === OPS.beginAnnotation) {
      levels.push(newLevel());
      found.push(levels.at(-1)!.parts);
    } else if (fn === OPS.paintFormXObjectEnd || fn === OPS.endAnnotation) levels.pop();
    else if (fn === OPS.beginMarkedContentProps || fn === OPS.beginMarkedContent) {
      const [name] = list.argsArray[op] as [string | { readonly name: string }];
      const tag = typeof name === "string" ? name : name.name;
      const letters: Letter[] = [];
      open.push(letters);
      // Layers. pdf.js adds some that are not in the drawing commands.
      if (tag !== "OC") parts.push({ tag, letters });
    } else if (fn === OPS.endMarkedContent) open.pop();
    else for (const letter of byOp.get(op) ?? []) for (const { open: around } of levels) for (const letters of around) letters.push(letter);
  });
  return found.map((parts) => parts.map((part) => ({ ...part, isBullet: isBullet(part.letters), isApart: farFigures(part.letters) })));
}

function hasBrokenPicture(page: PdfPage, list: OperatorList): boolean {
  return list.fnArray.some((fn, op) => {
    const id = IMAGE_OPS.has(fn) ? (list.argsArray[op] as readonly unknown[])[0] : null;
    if (typeof id !== "string") return false;
    const store = id.startsWith("g_") ? page.commonObjs : page.objs;
    return store.has(id) && !store.get(id);
  });
}

/** Text that is taken away from the page, the area it covers, and the letters to look at. */
interface Sample {
  readonly muted: readonly (number | string)[];
  readonly boxes: readonly Box[];
  readonly letters: Letter[];
}

async function inspectPage(page: PdfPage, tracer: PaintTracer, replacements: ReplacementCheck): Promise<PageResult> {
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
  /** At least half of the letter lies on the page. */
  const isOnPage = ({ left, right, top, bottom }: Box) => {
    const shown = Math.max(0, Math.min(right, width) - Math.max(left, 0)) * Math.max(0, Math.min(bottom, height) - Math.max(top, 0));
    return shown >= (right - left) * (bottom - top) * 0.5;
  };
  const written = new Map<number, Letter[]>();
  for (const [op, name] of fonts) {
    const glyphs = glyphsOf(list, op);
    const font = name && page.commonObjs.has(name) ? page.commonObjs.get(name) as RawFont | string : null;
    // Instead of a font it cannot use, pdf.js leaves a message, and texts without letters.
    if (typeof font === "string") limits.add("missing_parts");
    const own = lettersOf(op, glyphs, painted.get(op) ?? [], typeof font === "string" ? null : font);
    for (const index of gapsOf(glyphs)) if (own[index]) gaps.add(own[index]);
    written.set(op, own);
  }
  replacements.comparePage(page.ref?.num ?? 0, drawnParts(list, written));
  const covered: Letter[] = [];
  for (const own of written.values()) {
    const crowded = crowdedIn(own);
    if (crowded.isUnclear) limits.add("effects");
    covered.push(...crowded.covered);
    own.forEach((letter) => {
      if (isBlank(letter)) return;
      if (!letter.placed) letter.reason = "not_rendered";
      else if (!isOnPage(letter.placed.box)) letter.reason = "off_canvas";
      else if (letter.placed.size / pixelsPerPoint < MIN_FONT_SIZE) letter.reason = "tiny_font";
      else if (crowded.stacked.has(letter)) letter.reason = "clipped";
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
  const boxesOf = (ops: readonly number[]) => ops.flatMap((op) => byOp.get(op)!.map(({ placed }) => placed!.box));
  /** Draws the page without some text at a time and notes what became of the chosen letters. */
  const compare = async (groups: readonly Sample[]) => {
    for (const round of planRounds(groups.map(({ boxes }, id) => ({ id, boxes })), MAX_ROUNDS)) {
      const { picture, stencil } = await draw(page, tracer, new Set(round.flatMap((id) => groups[id]!.muted)));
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
  await compare([...byOp].map(([op, own]) => ({ muted: [op], boxes: boxesOf([op]), letters: own })));
  await compare(covered.filter((letter) => isOpen.has(letter)).map((letter) => ({ muted: [nameOf(letter)], boxes: [letter.placed!.box], letters: [letter] })));

  // Shadows and fake bold print a letter twice in the same place. Each print hides that the other was taken
  // away, so a pair without any ink of its own is compared once more with both gone. One of them is kept.
  const again = [...groupPrints(open)].filter(({ length }) => length > 1);
  const paired = new Map<number, number>();
  for (const { op } of again.flat()) paired.set(op, (paired.get(op) ?? 0) + 1);
  // Two different texts on top of each other can share a letter by chance. That is no second print. Within one command it is no chance.
  const isPrintedAgain = (group: readonly Letter[]) =>
    new Set(group.map(({ op }) => op)).size < group.length || group.some(({ op }) => paired.get(op)! * 2 >= byOp.get(op)!.length);
  /** The print that stays, for each letter that is only a repeat. */
  const repeats = new Map<Letter, Letter>();
  const joined = new Map<string, Sample>();
  const pieces = linePieces(open);
  const clearShares = new Map([...new Set(pieces.values())].map((piece) => [piece, piece.filter((letter) => inks.get(letter) === "clear").length / piece.length]));
  /** A person reads what is clear, and otherwise whole lines rather than single words. */
  const isReadBefore = (letter: Letter, other: Letter): boolean => {
    const [own, others] = [pieces.get(letter)!, pieces.get(other)!];
    const lead = clearShares.get(own)! - clearShares.get(others)!;
    return Math.abs(lead) > 0.5 ? lead > 0 : own.length > others.length;
  };
  for (const group of again.filter(isPrintedAgain)) {
    const kept = group.reduce((best, letter) => (isReadBefore(letter, best) ? letter : best));
    for (const letter of group) if (letter !== kept) repeats.set(letter, kept);
    if (group.some((letter) => inks.get(letter) === "clear")) {
      inks.set(kept, "clear");
      continue;
    }
    const ops = [...new Set(group.map(({ op }) => op))];
    const known = joined.get(ops.join());
    if (known) known.letters.push(kept);
    else joined.set(ops.join(), { muted: ops, boxes: boxesOf(ops), letters: [kept] });
  }
  await compare([...joined.values()]);
  const { strays, isUnclear } = strayRepeats(open, repeats);
  if (isUnclear) limits.add("missing_parts");
  for (const letter of strays) {
    repeats.delete(letter);
    inks.set(letter, "none");
  }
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

  /** Right beside a readable letter on the same line. A footnote mark stands higher. */
  const isInWord = (index: number) => {
    const [before, letter, after] = [kept[index - 1], kept[index]!, kept[index + 1]];
    return [[before, letter], [letter, after]].some(([from, to]) => from?.placed && to?.placed && [from, to].some(({ reason }) => !reason)
      && [from, to].every(({ text }) => /[\p{L}\p{N}]/u.test(text))
      && breakBetween(from, to) === "none" && gapBetween(from.placed, to.placed).beside < MIN_RAISE);
  };

  const visible = new TextBuilder(gaps);
  const hidden: HiddenText[] = [];
  let run: { op: number; reasons: HiddenReason[]; text: TextBuilder; isInWord: boolean } | null = null;
  const marks: string[] = [];
  const endRun = () => {
    if (!run) return;
    const reason = mostFrequent(run.reasons);
    const text = run.text.finish().join(" ");
    if (reason === "tiny_font" && letterCount(text) <= 2) {
      marks.push(text);
      // Without it the word says something else.
      if (run.isInWord) limits.add("missing_parts");
    } else hidden.push({ reason, text });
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
      visible.blank();
      run?.text.blank();
      return;
    }
    if (isMinor(letter)) {
      // With a point that nobody sees, "15" is 1.5 for a program.
      if (letter.reason && [kept[index - 1], kept[index + 1]].every((beside) => beside && !beside.reason && isDigit(beside))) limits.add("missing_parts");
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
    run ??= { op: letter.op, reasons: [], text: new TextBuilder(gaps), isInWord: false };
    run.op = letter.op;
    run.isInWord ||= isInWord(index);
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
  for (const [key, value] of (own.Custom ?? []) as Iterable<[string, unknown]>) add(key, value);
  for (const [key, value] of metadata ?? []) add(`XMP ${key}`, Array.isArray(value) ? value.join(", ") : value);
  // The same facts can be written as attributes, which pdf.js leaves out.
  const raw = (metadata as { getRaw?(): string } | null)?.getRaw?.() ?? "";
  for (const { attributes } of raw ? new DOMParser().parseFromString(raw, "text/xml").querySelectorAll("*") : []) {
    for (const { name, value } of attributes) if (!/^(?:xmlns|xml:|rdf:|stEvt:|stRef:)/i.test(name) && isUnusual(value)) add(`XMP ${name}`, value);
  }
  for (const title of outlineTitles(await pdf.getOutline())) add("Bookmark", title);
  for (const [name, file] of (await pdf.getAttachments()) ?? new Map<string, { description?: string }>()) {
    add("Attachment", describedFile(name, file?.description));
  }
  return found;
}

const describedFile = (name?: string, description?: string): string => [name, description].filter(Boolean).join(": ");

/** Texts of notes, form fields, links and attached files on a page, also of those that no viewer shows. */
async function annotationTexts(page: PdfPage): Promise<SideText[]> {
  const annotations = await page.getAnnotations({ intent: "any" });
  const texts = annotations.flatMap((annotation): unknown[] => [
    annotation.contentsObj?.str, annotation.alternativeText, annotation.fieldValue, annotation.defaultFieldValue, annotation.richText?.str,
    // The choices of an ordinary list are many and say nothing.
    ...(annotation.options ?? []).map(({ displayValue }: { displayValue?: unknown }) => (isUnusual(displayValue) ? displayValue : null)),
    isUnusual(annotation.titleObj?.str) ? annotation.titleObj.str : null,
    isUnusual(decodeUrl(annotation.url ?? annotation.unsafeUrl)) ? decodeUrl(annotation.url ?? annotation.unsafeUrl) : null,
  ]);
  return [
    ...texts.filter((text): text is string => typeof text === "string").map((text) => ({ place: "Annotation", text: text.trim() })),
    ...annotations.map(({ file }) => ({ place: "Attachment", text: describedFile(file?.filename, file?.description) })),
  ].filter(({ text }) => text);
}

function decodeUrl(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    return decodeURIComponent(url).replace(/[+_]/g, " ");
  } catch {
    return url;
  }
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
  const replacements = new ReplacementCheck(raw);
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
    const { unseen, unnamed, isOpen } = replacements.report(visibleText);
    if (unnamed) side.push({ place: "Description", text: unnamed });
    if (unseen) hidden.push({ reason: "replaced", text: unseen });
    if (isOpen && !raw.isProtected) limits.add("replacements");
    const known = new Set<string>();
    const isNew = ({ text }: SideText) => !known.has(text) && Boolean(known.add(text));
    return { kind: "pdf", visibleText, hidden, side: side.filter(isNew), limits: [...limits] };
  } finally {
    await task.destroy();
  }
}
