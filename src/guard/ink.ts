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
type Rgb = readonly [number, number, number];

/** Below this contrast a stroke does not count as readable. Light grey print (#ccc on white) still passes. */
export const MIN_CONTRAST = 1.6;
/** Below this, nobody notices that something was printed at all. Large letters are readable from here on. */
const FAINT_CONTRAST = 1.15;
/** Difference in colour that is readable without any difference in brightness, for example red on grey. */
const MIN_COLOR_DISTANCE = 40;
/** From this contrast on, a strong colour such as yellow on white is readable, although it is nearly as bright. */
const MIN_COLOR_CONTRAST = 1.25;
const STRONG_COLOR_DISTANCE = 60;
/** Two colours that are both darker than this look alike, whatever they are. */
const DARK = 0.03;
/** Share of a letter's strokes that has to be left. With less than half, one letter cannot be told from another. */
const MIN_SHARE = 0.5;
/** Of letters with an outline, the outline is enough, even if their inside has the colour of the paper. */
const MIN_SHARE_OUTLINED = 0.2;
/** Pixels filled less than this do not belong to a letter. */
const EDGE = 16;
/** From this share of the best filled pixel on, a pixel counts for the height. Thin upright strokes fill none completely. */
const MIN_FILL = 0.25;
const CELL = 96;
/** Nothing readable is stacked deeper than this in one cell. */
const MAX_PER_CELL = 4_000;
/** A box over more cells than this is kept on its own. A page can ask for boxes of any size. */
const MAX_CELLS = 10_000;

const LINEAR = Float64Array.from({ length: 256 }, (_, value) => {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});

const luminance = ([r, g, b]: Rgb): number => 0.2126 * LINEAR[Math.round(r)]! + 0.7152 * LINEAR[Math.round(g)]! + 0.0722 * LINEAR[Math.round(b)]!;

/** Position in the CIELAB colour space. */
function lab(color: Rgb): Rgb {
  const [r, g, b] = color.map((value) => LINEAR[Math.round(value)]!) as [number, number, number];
  const f = (value: number) => (value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** How well a colour stands out from another one: 2 is readable, 1 is a pale trace, 0 is nothing. */
export function standOut(color: Rgb, ground: Rgb, isLarge = false): 0 | 1 | 2 {
  const a = luminance(color);
  const b = luminance(ground);
  const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  if (contrast >= (isLarge ? FAINT_CONTRAST : MIN_CONTRAST)) return 2;
  const [l1, a1, b1] = lab(color);
  const [l2, a2, b2] = lab(ground);
  // The eye sees fine shapes badly in the direction from blue to yellow: yellow on white is hard to read.
  const distance = Math.hypot(l1 - l2, a1 - a2, (b1 - b2) * 0.3);
  if (Math.max(a, b) < DARK) return contrast >= FAINT_CONTRAST ? 1 : 0;
  if (distance >= MIN_COLOR_DISTANCE || contrast >= MIN_COLOR_CONTRAST && Math.hypot(l1 - l2, a1 - a2, b1 - b2) >= STRONG_COLOR_DISTANCE) return 2;
  return contrast >= FAINT_CONTRAST || distance >= MIN_COLOR_DISTANCE / 4 ? 1 : 0;
}

const at = ({ data }: Picture, index: number): Rgb => [data[index]!, data[index + 1]!, data[index + 2]!];

/** What is left of a letter on the page: strokes one can read, only a pale trace, a cut-off rest, or nothing. */
export type Ink = "clear" | "faint" | "cut" | "none";

export interface Look {
  readonly box: Box;
  /** Direction of the line. */
  readonly ux: number;
  readonly uy: number;
  /** Letter size in pixels. */
  readonly size: number;
  readonly isLarge: boolean;
  readonly isOutlined: boolean;
}

export interface Mark {
  readonly ink: Ink;
  /** How high the strokes really are, in pixels. A font can have letters far smaller than its size says. */
  readonly height: number;
}

/**
 * `complete` shows the page as it is, `without` the page without this letter, and `stencil` the letter alone on a
 * transparent ground, exactly as it would look if nothing covered, clipped or faded it.
 */
export function inkIn({ box, ux, uy, size, isLarge, isOutlined }: Look, complete: Picture, without: Picture, stencil: Picture): Mark {
  const { width, height } = complete;
  const left = Math.max(0, Math.floor(box.left));
  const top = Math.max(0, Math.floor(box.top));
  const right = Math.min(width, Math.ceil(box.right));
  const bottom = Math.min(height, Math.ceil(box.bottom));
  let peak = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) peak = Math.max(peak, stencil.data[(y * width + x) * 4 + 3]!);
  }
  if (peak < EDGE) return { ink: "none", height: 0 };

  /** Colour of the finished page right next to the letter, seen from one of its strokes. A letter needs such a gap to have a shape. */
  const reach = Math.max(3, Math.ceil(size * 0.6));
  const besides = (x: number, y: number): Rgb[] => {
    const found: Rgb[] = [];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      for (let step = 1; step <= reach; step += 1) {
        const px = x + dx * step;
        const py = y + dy * step;
        if (px < 0 || py < 0 || px >= width || py >= height) break;
        const index = (py * width + px) * 4;
        if (stencil.data[index + 3]! >= EDGE) continue;
        found.push(at(complete, index));
        break;
      }
    }
    return found;
  };

  // The best filled pixels tell most. Edges are left out, as they mix the letter with its surroundings.
  const needed = peak * 0.6;
  let strokes = 0;
  let clear = 0;
  let faint = 0;
  let lowest = Infinity;
  let highest = -Infinity;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const index = (y * width + x) * 4;
      const cover = stencil.data[index + 3]!;
      if (cover < Math.max(EDGE, peak * MIN_FILL)) continue;
      const across = x * -uy + y * ux;
      lowest = Math.min(lowest, across);
      highest = Math.max(highest, across);
      if (cover < needed) continue;
      strokes += 1;
      // A thin stroke fills a pixel only partly, which pales it. This works out the colour of the stroke itself.
      const behind = at(without, index);
      const color = at(complete, index).map((value, channel) =>
        Math.min(255, Math.max(0, behind[channel]! + (value - behind[channel]!) / (cover / 255)))) as unknown as Rgb;
      const change = standOut(color, behind, isLarge);
      if (change === 0) continue;
      const shape = besides(x, y).reduce<number>((best, ground) => (best === 2 ? best : Math.max(best, standOut(color, ground, isLarge))), 0);
      const seen = Math.min(change, shape);
      if (seen === 2) clear += 1;
      else if (seen === 1) faint += 1;
    }
  }
  const strokeHeight = highest - lowest + 1;
  if (clear >= strokes * (isOutlined ? MIN_SHARE_OUTLINED : MIN_SHARE)) return { ink: "clear", height: strokeHeight };
  if (clear + faint >= strokes * MIN_SHARE) return { ink: "faint", height: strokeHeight };
  return { ink: clear > 0 ? "cut" : faint > 0 ? "faint" : "none", height: strokeHeight };
}

export function overlapShare(a: Box, b: Box): number {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  if (width <= 0 || height <= 0) return 0;
  const smaller = Math.min((a.right - a.left) * (a.bottom - a.top), (b.right - b.left) * (b.bottom - b.top));
  return smaller > 0 ? (width * height) / smaller : 0;
}

/** The part of a box that another one covers. */
export function coveredShare(box: Box, other: Box): number {
  const [width, height] = [Math.min(box.right, other.right) - Math.max(box.left, other.left), Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top)];
  return width > 0 && height > 0 ? (width * height) / ((box.right - box.left) * (box.bottom - box.top)) : 0;
}

const isLarge = ({ left, top, right, bottom }: Box): boolean => !((right - left + CELL) * (bottom - top + CELL) <= MAX_CELLS * CELL ** 2);

/** Finds boxes near a box without comparing each with all others. */
export class BoxIndex<T> {
  readonly #cells = new Map<string, { box: Box; value: T }[]>();
  readonly #large: { box: Box; value: T }[] = [];
  #isFull = false;

  /** Something found no room, so `near` does not know everything. */
  get isFull(): boolean {
    return this.#isFull;
  }

  /** Says whether there was room for the box everywhere. */
  add(box: Box, value: T): boolean {
    let hasRoom = true;
    const put = (cell: { box: Box; value: T }[]) => {
      if (cell.length < MAX_PER_CELL) cell.push({ box, value });
      else hasRoom = false;
    };
    if (isLarge(box)) put(this.#large);
    else {
      for (const key of this.#keys(box)) {
        const cell = this.#cells.get(key) ?? [];
        this.#cells.set(key, cell);
        put(cell);
      }
    }
    this.#isFull ||= !hasRoom;
    return hasRoom;
  }

  /** Entries that share some area with the box. An entry can come up more than once. */
  *near(box: Box): Generator<{ readonly box: Box; readonly value: T }> {
    const cells = isLarge(box) ? [...this.#cells.values()] : [...this.#keys(box)].map((key) => this.#cells.get(key) ?? []);
    for (const cell of [this.#large, ...cells]) {
      for (const entry of cell) if (overlapShare(entry.box, box) > 0) yield entry;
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
 * come from that piece. Pieces that do not fit into `maxRounds` or the index are left out: nothing readable is stacked that deep.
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
    // Without a note of its place, a later piece in the same place would get into the same round.
    if (boxes.filter((box) => !placed.add(box, round)).length > 0) continue;
    (rounds[round] ??= []).push(id);
  }
  // A piece that was left out can have kept a round free that nobody else has used.
  return rounds.filter(Boolean);
}
