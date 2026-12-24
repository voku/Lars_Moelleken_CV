/**
 * Decides visibility by drawing: a page is drawn once as it is and once without a piece of text. If the two
 * pictures are the same where the strokes should be, nobody can see the text, no matter how it was hidden.
 */

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export type Picture = Pick<ImageData, "data" | "width" | "height">;

/** Below this contrast to what is behind it, a stroke does not count as readable. Light grey print (#aaa) still passes. */
const MIN_CONTRAST = 2;
/** Below this, nobody notices that something was printed at all. */
const FAINT_CONTRAST = 1.15;
/** Share of a letter's strokes that has to be left. With less than half, one letter cannot be told from another. */
const MIN_SHARE = 0.5;
const CELL = 96;

const LINEAR = Float64Array.from({ length: 256 }, (_, value) => {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});

/**
 * Contrast of a stroke to what is behind it. A thin stroke fills a pixel only partly, which pales it. `cover` is
 * how much of the pixel it fills, so the colour of the stroke itself can be worked out.
 */
function strokeContrast(complete: Picture["data"], without: Picture["data"], at: number, cover: number): number {
  const behind = 0.2126 * LINEAR[without[at]!]! + 0.7152 * LINEAR[without[at + 1]!]! + 0.0722 * LINEAR[without[at + 2]!]!;
  const colour = (channel: number) => {
    const back = without[at + channel]!;
    return LINEAR[Math.round(Math.min(255, Math.max(0, back + (complete[at + channel]! - back) / cover)))]!;
  };
  const stroke = 0.2126 * colour(0) + 0.7152 * colour(1) + 0.0722 * colour(2);
  return (Math.max(behind, stroke) + 0.05) / (Math.min(behind, stroke) + 0.05);
}

/** What is left of a letter on the page: strokes one can read, only a pale trace, a cut-off rest, or nothing. */
export type Ink = "clear" | "faint" | "cut" | "none";

/**
 * `complete` shows the page as it is, `without` the page without this letter, and `stencil` the letter alone on a
 * transparent ground, exactly as it would look if nothing covered, clipped or faded it.
 */
export function inkIn(box: Box, complete: Picture, without: Picture, stencil: Picture): Ink {
  const left = Math.max(0, Math.floor(box.left));
  const top = Math.max(0, Math.floor(box.top));
  const right = Math.min(complete.width, Math.ceil(box.right));
  const bottom = Math.min(complete.height, Math.ceil(box.bottom));
  let peak = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) peak = Math.max(peak, stencil.data[(y * complete.width + x) * 4 + 3]!);
  }
  if (peak < 16) return "none";
  // The best filled pixels tell most. Edges are left out, as they mix the letter with its surroundings.
  const needed = peak * 0.6;
  let strokes = 0;
  let clear = 0;
  let faint = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const at = (y * complete.width + x) * 4;
      const cover = stencil.data[at + 3]!;
      if (cover < needed) continue;
      strokes += 1;
      const contrast = strokeContrast(complete.data, without.data, at, cover / 255);
      if (contrast >= MIN_CONTRAST) clear += 1;
      else if (contrast >= FAINT_CONTRAST) faint += 1;
    }
  }
  if (clear >= strokes * MIN_SHARE) return "clear";
  if (clear + faint >= strokes * MIN_SHARE) return "faint";
  if (clear > 0) return "cut";
  return faint > 0 ? "faint" : "none";
}

export function overlapShare(a: Box, b: Box): number {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  if (width <= 0 || height <= 0) return 0;
  const smaller = Math.min((a.right - a.left) * (a.bottom - a.top), (b.right - b.left) * (b.bottom - b.top));
  return smaller > 0 ? (width * height) / smaller : 0;
}

/** Finds boxes near a box without comparing each with all others. */
export class BoxIndex<T> {
  readonly #cells = new Map<string, { box: Box; value: T }[]>();

  add(box: Box, value: T): void {
    for (const key of this.#keys(box)) {
      const cell = this.#cells.get(key);
      if (cell) cell.push({ box, value });
      else this.#cells.set(key, [{ box, value }]);
    }
  }

  /** Entries that share some area with the box. An entry can come up more than once. */
  *near(box: Box): Generator<{ readonly box: Box; readonly value: T }> {
    for (const key of this.#keys(box)) {
      for (const entry of this.#cells.get(key) ?? []) {
        if (overlapShare(entry.box, box) > 0) yield entry;
      }
    }
  }

  *#keys({ left, top, right, bottom }: Box): Generator<string> {
    for (let y = Math.floor(top / CELL); y <= Math.floor(bottom / CELL); y += 1) {
      for (let x = Math.floor(left / CELL); x <= Math.floor(right / CELL); x += 1) yield `${x}:${y}`;
    }
  }
}

export interface Piece {
  readonly id: number;
  readonly boxes: readonly Box[];
}

/**
 * Splits text pieces into rounds. No two pieces of a round overlap, so a change in a piece's box can only
 * come from that piece. Pieces that do not fit into `maxRounds` are left out: nothing readable is stacked that deep.
 */
export function planRounds(pieces: readonly Piece[], maxRounds: number): number[][] {
  const rounds: number[][] = [];
  const placed = new BoxIndex<number>();
  for (const { id, boxes } of pieces) {
    const taken = new Set<number>();
    for (const box of boxes) for (const { value } of placed.near(box)) taken.add(value);
    let round = 0;
    while (taken.has(round)) round += 1;
    if (round >= maxRounds) continue;
    (rounds[round] ??= []).push(id);
    for (const box of boxes) placed.add(box, round);
  }
  return rounds;
}
