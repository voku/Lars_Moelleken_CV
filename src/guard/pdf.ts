import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { BoxIndex, inkIn, overlapShare, planRounds, type Box, type Ink, type Picture } from "./ink";
import { textEntries } from "./pdfStrings";
import { shownIn } from "./text";
import { UnreadableFileError, type HiddenReason, type HiddenText, type Inspection, type LimitId, type SideText } from "./types";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const ASSETS = `${import.meta.env.BASE_URL}pdfjs/`;
const MAX_PAGES = 30;
/** Pixels per PDF point. Fine enough that the strokes of small print fill at least one pixel. */
const SCALE = 3;
const MAX_SIDE = 5000;
const MAX_ROUNDS = 16;
/** In points. Footnote marks in ordinary documents get down to about 4.2. */
const MIN_FONT_SIZE = 4;
/** Two prints of a letter that overlap this much are the same letter for a reader, for example fake bold. */
const TWIN_OVERLAP = 0.6;

const TEXT_OPS = new Set([
  pdfjs.OPS.showText, pdfjs.OPS.showSpacedText, pdfjs.OPS.nextLineShowText, pdfjs.OPS.nextLineSetSpacingShowText,
]);
const IMAGE_OPS = new Set([
  pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageMaskXObject,
  pdfjs.OPS.paintImageXObjectRepeat, pdfjs.OPS.paintSolidColorImageMask,
]);

/** The parts of a pdf.js glyph this check uses. */
interface RawGlyph {
  readonly unicode: string;
  readonly fontChar: string;
  readonly width: number;
  readonly isSpace: boolean;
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
  reason: HiddenReason | null;
}

interface OperatorList {
  readonly fnArray: readonly number[];
  readonly argsArray: readonly unknown[];
}

/** Spaces, control characters and icons from symbol fonts carry no words. */
const isBlank = ({ text }: Letter): boolean => /^[\s\p{Cc}\p{Co}]*$/u.test(text);
/** Nobody can hide a message in punctuation, and thin dots, lines and dashes are easily taken for hidden. */
const isMinor = ({ text }: Letter): boolean => /^[\p{P}\p{S}]+$/u.test(text);

const letterCount = (text: string): number => (text.match(/[\p{L}\p{N}]/gu) ?? []).length;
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
  readonly place: ((glyph: RawGlyph) => Placed) | null;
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
  stencil: CanvasRenderingContext2D | null = null;
  /** Called for every letter. */
  onLetter: ((op: number, letter: Painted) => void) | null = null;

  #op = -1;
  #isText = false;
  #isType3 = false;
  #scales = 0;
  #filled = "";
  /** Where the canvas of a context lies on the page. pdf.js draws transparency groups on canvases of their own. */
  readonly #origins = new WeakMap<CanvasRenderingContext2D, Origin>();
  /** pdf.js reads the position of the surrounding canvas right before it sets up the canvas of a group. */
  #lastRead: CanvasRenderingContext2D | null = null;

  /** For pdf.js, which asks before each command whether it should run. */
  readonly follow = (index: number, list: OperatorList): boolean => {
    this.#op = index;
    this.#isText = TEXT_OPS.has(list.fnArray[index]!);
    this.#isType3 = this.#isText && glyphsOf(list, index).some((entry) => isGlyph(entry) && entry.operatorListId !== undefined);
    this.#scales = 0;
    this.#filled = "";
    return true;
  };

  /** After the last command. */
  rest(): void {
    this.#isText = false;
  }

  wrap(context: CanvasRenderingContext2D, isPage: boolean): CanvasRenderingContext2D {
    const tracer = this;
    // Canvases made while a letter is drawn only prepare a part of it.
    if (this.#isText) return context;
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
      if (tracer.#isType3 && origin && args[0] === args[1] && (tracer.#scales += 1) > 1) {
        const matrix = getTransform();
        tracer.onLetter?.(tracer.#op, { character: null, place: (glyph) => placeDrawing(matrix, glyph, origin) });
      } else if (tracer.#isType3) tracer.#scales = Math.max(1, tracer.#scales);
      return result;
    });

    for (const name of ["fillText", "strokeText", "fill", "stroke", "fillRect", "drawImage"]) {
      const isLetter = name.endsWith("Text");
      replace(name, (original) => (...args) => {
        const origin = tracer.#origins.get(context);
        if (!tracer.#isText || !origin) return original(...args);
        if (isLetter && !tracer.#isType3) {
          const placed = tracer.onLetter && place(getTransform(), context, String(args[0]), Number(args[1]), Number(args[2]), origin);
          // A letter can be filled and then outlined. That is still one letter.
          const mark = placed ? `${String(args[0])} ${placed.x} ${placed.y}` : "";
          if (placed && !(name === "strokeText" && mark === tracer.#filled)) {
            tracer.onLetter!(tracer.#op, { character: String(args[0]), place: () => placed });
          }
          tracer.#filled = name === "fillText" ? mark : "";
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

function place({ a, b, c, d, e, f }: DOMMatrix, context: CanvasRenderingContext2D, character: string, x: number, y: number, origin: Origin): Placed {
  const metrics = context.measureText(character);
  const fontSize = Number.parseFloat(/([\d.]+)px/.exec(context.font)?.[1] ?? "0");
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
    // The smaller of both directions, so text squeezed flat counts as small.
    size: fontSize * Math.min(across, Math.hypot(c, d)),
    advance: metrics.width * across,
  };
}

/** A letter of a Type 3 font. `matrix` maps one unit to the font size. */
function placeDrawing({ a, b, c, d, e, f }: DOMMatrix, { width }: RawGlyph, origin: Origin): Placed {
  // Widths of nearly all Type 3 fonts are given in thousandths. An odd one only makes the box wider or narrower.
  const advance = Math.min(Math.max(width > 10 ? width / 1000 : width, 0.1), 2);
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
    size: Math.min(across, Math.hypot(c, d)),
    advance: advance * across,
  };
}

const INK_REASON: Record<Ink, HiddenReason | null> = { clear: null, faint: "low_contrast", cut: "clipped", none: "no_mark" };

interface PageResult {
  readonly lines: readonly string[];
  readonly hidden: readonly HiddenText[];
  readonly isScan: boolean;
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
  await page.render({
    canvas: context.canvas,
    viewport,
    operationsFilter: (index: number, operators: OperatorList) => {
      list = operators;
      return tracer.follow(index, operators);
    },
  } as unknown as Parameters<PdfPage["render"]>[0]).promise;
  tracer.rest();
  const drawing = {
    picture: context.getImageData(0, 0, width, height),
    stencil: stencil.getImageData(0, 0, width, height),
    list,
  };
  context.canvas.width = context.canvas.height = stencil.canvas.width = stencil.canvas.height = 0;
  return drawing;
}

/** Turns one text command into letters. Spaces that only exist as a gap are added later, when the text is built. */
function lettersOf(op: number, glyphs: readonly unknown[], painted: readonly Painted[]): Letter[] {
  const raw = glyphs.filter(isGlyph);
  const letters = raw.map((glyph): Letter => ({ text: glyph.unicode, op, placed: null, reason: null }));
  let next = 0;
  for (const { character, place: locate } of painted) {
    // An accent belongs to the letter before.
    const found = character === null ? next : raw.findIndex((glyph, index) => index >= next && glyph.fontChar === character);
    if (found === -1 || found >= raw.length) continue;
    letters[found]!.placed = locate?.(raw[found]!) ?? null;
    next = found + 1;
  }
  return letters;
}

/** pdf.js separates words with a number when the file has no space there. */
function gapsOf(glyphs: readonly unknown[]): ReadonlySet<number> {
  const gaps = new Set<number>();
  let index = 0;
  for (const entry of glyphs) {
    if (isGlyph(entry)) index += 1;
    else if (typeof entry === "number" && entry < -170) gaps.add(index);
  }
  return gaps;
}

type Break = "none" | "word" | "line";

/** How a letter follows the one before it: in the same word, after a gap, or on another line. */
function breakBetween(previous: Letter, letter: Letter): Break {
  const from = previous.placed;
  const to = letter.placed;
  // Without a position there is nothing to compare. Separate commands count as separate words.
  if (!from || !to) return previous.op === letter.op ? "none" : "word";
  const dx = to.x - (from.x + from.ux * from.advance);
  const dy = to.y - (from.y + from.uy * from.advance);
  const along = dx * from.ux + dy * from.uy;
  const beside = Math.abs(dy * from.ux - dx * from.uy);
  const size = Math.max(from.size, to.size);
  if (beside > size * 0.5 || along < -size * 1.5) return "line";
  return along > size * 0.15 ? "word" : "none";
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
    else if (this.#line && (kind === "word" || this.#hasGap || this.gaps.has(letter))) this.#line += " ";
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

/** A pale or cut-off letter can still be read if the letters around it in the same word are clear. */
function hasClearWord(letters: readonly Letter[], index: number, inks: ReadonlyMap<Letter, Ink>): boolean {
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

async function inspectPage(page: PdfPage, tracer: PaintTracer): Promise<PageResult> {
  const painted = new Map<number, Painted[]>();
  tracer.onLetter = (op, letter) => {
    const known = painted.get(op);
    if (known) known.push(letter);
    else painted.set(op, [letter]);
  };
  const { picture: complete, list } = await draw(page, tracer, new Set());
  tracer.onLetter = null;
  if (!list) return { lines: [], hidden: [], isScan: false };
  const { width, height } = complete;
  const pixelsPerPoint = width / page.getViewport({ scale: 1 }).width;

  const letters: Letter[] = [];
  const gaps = new Set<Letter>();
  const isOnPage = ({ left, right, top, bottom }: Box) => right > 0 && bottom > 0 && left < width && top < height;
  list.fnArray.forEach((fn, op) => {
    if (!TEXT_OPS.has(fn)) return;
    const glyphs = glyphsOf(list, op);
    const own = lettersOf(op, glyphs, painted.get(op) ?? []);
    for (const index of gapsOf(glyphs)) if (own[index]) gaps.add(own[index]);
    for (const letter of own) {
      if (isBlank(letter)) continue;
      if (!letter.placed) letter.reason = "not_rendered";
      else if (!isOnPage(letter.placed.box)) letter.reason = "off_canvas";
      else if (letter.placed.size / pixelsPerPoint < MIN_FONT_SIZE) letter.reason = "tiny_font";
    }
    letters.push(...own);
  });

  const open = letters.filter((letter) => letter.placed && !letter.reason && !isBlank(letter));
  const isOpen = new Set(open);
  const byOp = new Map<number, Letter[]>();
  for (const letter of open) {
    const known = byOp.get(letter.op);
    if (known) known.push(letter);
    else byOp.set(letter.op, [letter]);
  }

  const inks = new Map<Letter, Ink>();
  /** Draws the page without some text commands at a time and notes what became of the chosen letters. */
  const compare = async (groups: readonly { readonly ops: readonly number[]; readonly letters: readonly Letter[] }[]) => {
    const pieces = groups.map(({ ops }, id) => ({ id, boxes: ops.flatMap((op) => byOp.get(op)!.map(({ placed }) => placed!.box)) }));
    for (const round of planRounds(pieces, MAX_ROUNDS)) {
      const { picture, stencil } = await draw(page, tracer, new Set(round.flatMap((id) => groups[id]!.ops)));
      for (const id of round) {
        for (const letter of groups[id]!.letters) inks.set(letter, inkIn(letter.placed!.box, complete, picture, stencil));
      }
    }
  };
  await compare([...byOp].map(([op, own]) => ({ ops: [op], letters: own })));

  // Shadows and fake bold print a letter twice in the same place. Each print hides that the other was taken
  // away, so a pair without any ink of its own is compared once more with both gone. One of them is kept.
  const seen = new BoxIndex<Letter[]>();
  const pairs: Letter[][] = [];
  for (const letter of open) {
    const { box } = letter.placed!;
    let pair: Letter[] | undefined;
    for (const { value } of seen.near(box)) {
      const [first] = value;
      if (first!.op !== letter.op && first!.text === letter.text && overlapShare(first!.placed!.box, box) >= TWIN_OVERLAP) pair = value;
    }
    if (pair) pair.push(letter);
    else {
      pairs.push(pair = [letter]);
      seen.add(box, pair);
    }
  }
  const paired = new Map<number, number>();
  for (const pair of pairs) if (pair.length > 1) for (const { op } of pair) paired.set(op, (paired.get(op) ?? 0) + 1);
  // Two different texts on top of each other can share a letter by chance. That is no second print.
  const isPrintedAgain = (pair: readonly Letter[]) => pair.length > 1
    && pair.every(({ op }) => paired.get(op)! * 2 >= byOp.get(op)!.length);
  const repeated = pairs.filter(isPrintedAgain);
  const joined = new Map<string, { ops: readonly number[]; letters: Letter[] }>();
  for (const pair of repeated) {
    if (pair.some((letter) => inks.get(letter) === "clear")) {
      inks.set(pair[0]!, "clear");
      continue;
    }
    const ops = [...new Set(pair.map(({ op }) => op))];
    const group = joined.get(ops.join());
    if (group) group.letters.push(pair[0]!);
    else joined.set(ops.join(), { ops, letters: [pair[0]!] });
  }
  await compare([...joined.values()]);
  const repeats = new Set(repeated.flatMap((pair) => pair.slice(1)));
  const kept = letters.filter((letter) => !repeats.has(letter));
  for (const [index, letter] of kept.entries()) {
    if (!isOpen.has(letter)) continue;
    const ink = inks.get(letter) ?? "none";
    letter.reason = ink !== "none" && ink !== "clear" && hasClearWord(kept, index, inks) ? null : INK_REASON[ink];
  }

  const visible = new TextBuilder(gaps);
  const hidden: HiddenText[] = [];
  let run: { op: number; reasons: HiddenReason[]; text: TextBuilder } | null = null;
  const endRun = () => {
    if (run) hidden.push({ reason: mostFrequent(run.reasons), text: run.text.finish().join(" ") });
    run = null;
  };
  let unpainted = 0;
  let count = 0;
  for (const letter of kept) {
    if (isBlank(letter)) {
      visible.gap();
      run?.text.gap();
      continue;
    }
    if (isMinor(letter)) {
      (run?.text ?? visible).add(letter);
      continue;
    }
    count += 1;
    if (!letter.reason) {
      endRun();
      visible.add(letter);
      continue;
    }
    if (letter.reason === "not_rendered") unpainted += 1;
    if (run && run.op !== letter.op && run.reasons.at(-1) !== letter.reason) endRun();
    run ??= { op: letter.op, reasons: [], text: new TextBuilder(gaps) };
    run.op = letter.op;
    run.reasons.push(letter.reason);
    run.text.add(letter);
    visible.gap();
  }
  endRun();
  const hasImage = list.fnArray.some((fn) => IMAGE_OPS.has(fn));
  return { lines: visible.finish(), hidden, isScan: hasImage && unpainted > 0 && unpainted >= count * 0.9 };
}

function outlineTitles(items: readonly { title?: string; items?: unknown }[] | null): string[] {
  return (items ?? []).flatMap((item) => [item.title ?? "", ...outlineTitles((item.items ?? []) as { title?: string; items?: unknown }[])]).filter(Boolean);
}

async function sideTexts(pdf: pdfjs.PDFDocumentProxy): Promise<SideText[]> {
  const found: SideText[] = [];
  const add = (place: string, text: unknown) => {
    if (typeof text === "string" && text.trim()) found.push({ place, text: text.trim() });
  };
  const { info, metadata } = await pdf.getMetadata();
  const own = info as Record<string, unknown>;
  for (const key of ["Title", "Author", "Subject", "Keywords"]) add(key, own[key]);
  for (const [key, value] of Object.entries((own.Custom ?? {}) as Record<string, unknown>)) add(key, value);
  for (const [key, value] of metadata ?? []) add(`XMP ${key}`, Array.isArray(value) ? value.join(", ") : value);
  for (const title of outlineTitles(await pdf.getOutline())) add("Bookmark", title);
  for (const [name, file] of (await pdf.getAttachments()) ?? new Map<string, { description?: string }>()) {
    add("Attachment", [name, file?.description].filter(Boolean).join(": "));
  }
  return found;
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
  // pdf.js takes the data over, so the raw file is searched first.
  const raw = await textEntries(data);
  const task = pdfjs.getDocument({
    data,
    CanvasFactory: TracedCanvasFactory,
    cMapUrl: `${ASSETS}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${ASSETS}standard_fonts/`,
    wasmUrl: `${ASSETS}wasm/`,
    iccUrl: `${ASSETS}iccs/`,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });
  try {
    const pdf = await task.promise.catch((error: Error) => {
      throw new UnreadableFileError(error.name === "PasswordException" ? "password" : "damaged");
    });
    const lines: string[] = [];
    const hidden: HiddenText[] = [];
    const limits = new Set<LimitId>();
    const side = await sideTexts(pdf);
    if (pdf.numPages > MAX_PAGES) limits.add("too_many_pages");
    for (let number = 1; number <= Math.min(pdf.numPages, MAX_PAGES); number += 1) {
      const page = await pdf.getPage(number);
      const result = await inspectPage(page, tracer);
      lines.push(...result.lines);
      if (result.isScan) limits.add("scan");
      hidden.push(...result.hidden);
      for (const annotation of await page.getAnnotations()) {
        for (const value of [annotation.contentsObj?.str, annotation.alternativeText, annotation.fieldValue]) {
          if (typeof value === "string" && value.trim()) side.push({ place: "Annotation", text: value.trim() });
        }
      }
      page.cleanup();
    }
    if (raw.isProtected) limits.add("protected");
    const visibleText = lines.join("\n");
    const isShown = shownIn(visibleText);
    for (const { key, text } of raw.entries) if (key === "Alt") side.push({ place: "Description", text });
    const replacements = raw.entries.filter(({ key }) => key === "ActualText").map(({ text }) => text);
    // Some programs give a wrong character for a single letter. That is a flaw and no message.
    const unseen = replacements.filter((text) => !isShown(text)).join(" ");
    if (letterCount(unseen) >= 3) hidden.push({ reason: "replaced", text: unseen });
    const spelled = replacements.filter((text) => letterCount(text) <= 3 && !LIGATURE.test(text)).join("");
    if (letterCount(spelled) >= 12 && !isShown(spelled)) limits.add("replacements");
    return { kind: "pdf", visibleText, hidden, side, limits: [...limits] };
  } finally {
    await task.destroy();
  }
}
