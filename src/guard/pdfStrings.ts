import { letterCount, shownIn } from "./text";

/**
 * PDF files can carry a second text for what they print: `/ActualText` replaces the printed words when software
 * reads the page, `/Alt` describes a picture. pdf.js does not hand these out, so they are searched in the file.
 */
export interface TextEntry {
  readonly key: "ActualText" | "Alt";
  readonly text: string;
}

/** Drawing commands can stand in marked parts. A part has a tag and can have a replacement for all that is printed in it. */
interface MarkedPart {
  readonly tag: string;
  readonly replacement: string | null;
}

/** The marked parts of one stream of drawing commands, in the order they start. */
interface MarkedStream {
  readonly id: string;
  /** Forms are drawn as a piece of a page, and pdf.js does not say which one it draws. */
  readonly isForm: boolean;
  readonly parts: readonly MarkedPart[];
}

export interface FoundEntries {
  /** Entries outside of the drawing commands. */
  readonly entries: readonly TextEntry[];
  readonly streams: readonly MarkedStream[];
  /** Numbers of the streams that draw a page, by the number of the page object. */
  readonly contentsOf: (page: number) => readonly string[];
  readonly isProtected: boolean;
  /** A part of the file is packed in a way this search does not know, or an entry has a form it cannot follow. */
  readonly isIncomplete: boolean;
}

const MAX_STREAM = 30_000_000;
/** Bytes at the end of a packed stream that may not belong to it. */
const MAX_REST = 16;
const ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };
const GAP = String.raw`(?:\s|%[^\r\n]*[\r\n])*`;

/** Names can have any letter written as a number, for example `/Actual#54ext`. */
const named = (word: string): string =>
  `${[...word].map((char) => `(?:${char}|#${char.charCodeAt(0).toString(16)})`).join("")}(?![^\\s()<>[\\]{}/%])`;
const plainName = (name: string): string => name.replace(/#([0-9a-f]{2})/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)));

const ENTRY = new RegExp(`/(${named("ActualText")}|${named("Alt")})${GAP}`, "gi");
const FILTER = new RegExp(`/${named("Filter")}${GAP}(\\[[^\\]]*\\]|/[^\\s()<>[\\]{}/%]+|\\d+\\s+\\d+\\s+R)?`, "i");
const CONTENTS = new RegExp(`/${named("Contents")}${GAP}(\\d+\\s+\\d+\\s+R|\\[[^\\]]*\\])`);
const ENCRYPT = new RegExp(`/${named("Encrypt")}${GAP}(?:\\d+\\s+\\d+\\s+R|<<)`, "i");
const PICTURE_FILTER = /^(?:DCT|JPX|CCITTFax|JBIG2)/;
const FORM = /\/Subtype\s*\/Form\b/;
const PICTURE_OR_FONT = /\/Subtype\s*\/Image\b|\/Length1\b/;

/** One character per byte, so patterns can be searched in binary data. */
function binaryString(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 32_768) text += String.fromCharCode(...bytes.subarray(at, at + 32_768));
  return text;
}

const bytesOf = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(text, (char) => char.charCodeAt(0));
const fromHex = (text: string): string =>
  (text.replace(/[^0-9A-Fa-f]/g, "").match(/..?/g) ?? []).map((pair) => String.fromCharCode(Number.parseInt(pair.padEnd(2, "0"), 16))).join("");

function decodeText(raw: string): string {
  const data = bytesOf(raw);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder("utf-16be").decode(data.subarray(2));
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder("utf-16le").decode(data.subarray(2));
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) return new TextDecoder().decode(data.subarray(3));
  return new TextDecoder("windows-1252").decode(data);
}

interface FoundString {
  readonly text: string;
  /** Position after the string. */
  readonly end: number;
}

/** Reads the string at a position. Brackets inside it only need a backslash if they have no partner. */
function stringAt(source: string, start: number): FoundString | null {
  if (source[start] === "<" && source[start + 1] !== "<") {
    const end = source.indexOf(">", start);
    return end === -1 ? null : { text: fromHex(source.slice(start, end)), end: end + 1 };
  }
  if (source[start] !== "(") return null;
  let depth = 0;
  let text = "";
  for (let at = start; at < source.length; at += 1) {
    const char = source[at]!;
    if (char === "\\") {
      const code = /^(?:\r\n|[0-7]{1,3}|[^])/.exec(source.slice(at + 1, at + 4))?.[0] ?? "";
      at += code.length;
      if (/^[0-7]/.test(code)) text += String.fromCharCode(Number.parseInt(code, 8) & 255);
      else if (!/^[\r\n]/.test(code)) text += ESCAPES[code] ?? code;
      continue;
    }
    if (char === "(" && (depth += 1) === 1) continue;
    if (char === ")" && (depth -= 1) === 0) return { text, end: at + 1 };
    text += char;
  }
  return null;
}

async function inflate(packed: string): Promise<string> {
  const bytes = bytesOf(packed);
  const end = Math.max(0, bytes.length - MAX_REST);
  const reader = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      controller.enqueue(bytes.subarray(0, end));
      // Most streams have a line break too much at the end. The error for that throws away all that has not been read
      // yet, so the last bytes come one by one, each after everything before it has been read.
      for (let at = end; at < bytes.length; at += 1) controller.enqueue(bytes.subarray(at, at + 1));
      controller.close();
    },
  }).pipeThrough(new DecompressionStream("deflate")).getReader();
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done || text.length > MAX_STREAM) break;
      text += binaryString(value);
    }
  } catch {
    // Not compressed this way, or with extra bytes at the end. What came out before is still good.
  }
  await reader.cancel().catch(() => undefined);
  return text;
}

function fromAscii85(text: string): string {
  let result = "";
  const digits = text.replace(/\s|^<~/g, "").split("~")[0]!.replace(/z/g, "!!!!!");
  for (let at = 0; at < digits.length; at += 5) {
    const group = digits.slice(at, at + 5);
    let value = 0;
    for (const char of group.padEnd(5, "u")) value = value * 85 + char.charCodeAt(0) - 33;
    result += [24, 16, 8, 0].map((shift) => String.fromCharCode(Math.floor(value / 2 ** shift) & 255)).join("").slice(0, group.length - 1);
  }
  return result;
}

const UNPACK: Readonly<Record<string, (data: string) => string | Promise<string>>> = {
  FlateDecode: inflate, Fl: inflate, ASCII85Decode: fromAscii85, A85: fromAscii85, ASCIIHexDecode: fromHex, AHx: fromHex,
};

/** Comments, brackets, names, numbers and commands. Strings are read by `stringAt`. */
const TOKEN = /%[^\r\n]*|<<|<[^>]*>|\/?[^\s()<>[\]{}/%]+|\S/g;

/** Start of a marked part. Its tag and its entries stand between `from` and `to`. */
interface Opening {
  readonly tag: string;
  readonly from: number;
  readonly to: number;
  replacement: string | null;
}

/** Finds where marked parts start in drawing commands. Parts of layers are left out, because pdf.js adds some of its own. */
function openingsIn(source: string): Opening[] {
  const openings: Opening[] = [];
  const token = new RegExp(TOKEN);
  let from = 0;
  let first = "";
  for (let match = token.exec(source); match; match = token.exec(source)) {
    const [word] = match;
    if (word.startsWith("%")) continue;
    if (word === "(") token.lastIndex = stringAt(source, match.index)?.end ?? source.length;
    if (!/^[A-Za-z'"]/.test(word) || /^(?:true|false|null|R)$/.test(word)) {
      first ||= word;
      continue;
    }
    // Between these two commands stand the bytes of a picture.
    if (word === "ID") token.lastIndex += Math.max(0, source.slice(token.lastIndex).search(/\sEI(?!\S)/));
    const tag = plainName(first.slice(1));
    if ((word === "BDC" || word === "BMC") && first.startsWith("/") && tag !== "OC") openings.push({ tag, from, to: match.index, replacement: null });
    from = token.lastIndex;
    first = "";
  }
  return openings;
}

/** Unpacks one stream. Null means that it is packed in a way this search does not know. */
async function unpack(data: string, filters: readonly string[]): Promise<string | null> {
  let text = data;
  for (const filter of filters) {
    const step = UNPACK[filter];
    if (!step) return null;
    text = await step(text);
  }
  return text;
}

export async function textEntries(data: ArrayBuffer): Promise<FoundEntries> {
  const file = binaryString(new Uint8Array(data));
  // Texts of protected files are encrypted. pdf.js can open such a file, but this search cannot read it.
  if (ENCRYPT.test(file)) return { entries: [], streams: [], contentsOf: () => [], isProtected: true, isIncomplete: false };

  const sources: { readonly id: string; readonly isForm: boolean; readonly text: string }[] = [];
  /** Streams that stand unpacked in the file. They are searched on their own. */
  const plain: { readonly from: number; readonly to: number }[] = [];
  let isIncomplete = false;
  for (const match of file.matchAll(/stream\r?\n/g)) {
    if (file.startsWith("end", match.index - 3)) continue;
    const at = file.lastIndexOf("obj", match.index);
    const id = /(\d+)\s+\d+\s*$/.exec(file.slice(Math.max(0, at - 30), Math.max(0, at)))?.[1] ?? "";
    const head = file.slice(at + 3, match.index);
    const start = match.index + match[0].length;
    const end = file.indexOf("endstream", start);
    const packed = file.slice(start, end === -1 ? undefined : end);
    const filter = FILTER.exec(head);
    if (!filter) {
      plain.push({ from: start, to: start + packed.length });
      sources.push({ id, isForm: FORM.test(head), text: packed });
      continue;
    }
    const filters = [...(filter[1] ?? "").matchAll(/\/([^\s()<>[\]{}/%]+)/g)].map(([, name]) => plainName(name!));
    // Pictures. The words of a page cannot be packed like this.
    if (filters.some((name) => PICTURE_FILTER.test(name))) continue;
    // Unpacking every picture takes long. The label alone could be a lie, but real ones do not start with plain letters.
    if (PICTURE_OR_FONT.test(head) && /[^\t\r\n -~]/.test((await unpack(packed.slice(0, 4096), filters) ?? "\0").slice(0, 1000))) continue;
    const text = filters.length > 0 ? await unpack(packed, filters) : null;
    if (text === null) isIncomplete = true;
    else sources.push({ id, isForm: FORM.test(head), text });
  }

  /** What an object says, up to the end of the part it stands in: in the file itself, the newest first, or packed into a stream. */
  function* bodiesOf(id: string): Generator<string> {
    for (const { index, 0: match } of [...file.matchAll(new RegExp(`(?<!\\d)${id}\\s+\\d+\\s+obj${GAP}`, "g"))].reverse()) yield file.slice(index + match.length);
    for (const { text } of sources) {
      const list = /^\s*\d+(?:\s+\d+)+/.exec(text)?.[0];
      const numbers = list?.trim().split(/\s+/) ?? [];
      const at = numbers.findIndex((number, index) => index % 2 === 0 && number === id);
      if (at === -1) continue;
      // Positions count from the end of this list, give or take the space after it.
      const first = text.slice(list!.length).search(/\S/) + list!.length;
      yield text.slice(first + Number(numbers[at + 1]));
    }
  }
  const lookUp = (id: string): FoundString | null => {
    for (const body of bodiesOf(id)) {
      const found = stringAt(body, 0);
      if (found) return found;
    }
    return null;
  };
  const contentsOf = (page: number): string[] => {
    for (const body of bodiesOf(String(page))) {
      const value = CONTENTS.exec(body)?.[1];
      if (!value) continue;
      const ids = (list: string) => [...list.matchAll(/(\d+)\s+\d+\s+R/g)].map(([, id]) => id!);
      if (value.startsWith("[")) return ids(value);
      // The list can be an object of its own.
      const [target] = bodiesOf(ids(value)[0]!);
      return target?.startsWith("[") ? ids(target.slice(0, target.indexOf("]"))) : ids(value);
    }
    return [];
  };

  const entries: TextEntry[] = [];
  const search = (source: string, parts: readonly Opening[], isSkipped: (at: number) => boolean) => {
    for (const match of source.matchAll(ENTRY)) {
      if (isSkipped(match.index)) continue;
      const start = match.index + match[0].length;
      const reference = /^(\d+)\s+\d+\s+R/.exec(source.slice(start, start + 30))?.[1];
      const found = reference ? lookUp(reference) : stringAt(source, start);
      if (!found) {
        isIncomplete = true;
        continue;
      }
      const text = decodeText(found.text).trim();
      const key = plainName(match[1]!).length === 3 ? "Alt" : "ActualText";
      const part = key === "ActualText" ? parts.find(({ from, to }) => match.index >= from && match.index < to) : undefined;
      if (part) part.replacement = text;
      else if (/[\p{L}\p{N}]/u.test(text)) entries.push({ key, text });
    }
  };
  search(file, [], (at) => plain.some(({ from, to }) => at >= from && at < to));
  const streams = sources.map(({ id, isForm, text }): MarkedStream => {
    const parts = openingsIn(text);
    search(text, parts, () => false);
    return { id, isForm, parts };
  });
  return { entries, streams, contentsOf, isProtected: false, isIncomplete };
}

/** A marked part as pdf.js draws it, with the names of the letters in it. */
export interface DrawnPart {
  readonly tag: string;
  readonly letters: readonly { text: string }[];
}

interface Replacement {
  readonly text: string;
  readonly printed: string;
  /** The printed letters have no name and got theirs from the replacement. */
  readonly isTaken: boolean;
}

export interface ReplacementReport {
  /** Replacements that say something else than what is printed. */
  readonly unseen: string;
  /** Replacements for signs without a name, icons for example. Nobody can compare them. */
  readonly unnamed: string;
  /** Some replacements are too short to tell, or could not be compared. */
  readonly isOpen: boolean;
}

/** Joined letters, which many programs spell out this way. */
const LIGATURE = /^(?:f?f[ijlt]?|t[tif]|[sc]t|th)$/i;
/** Letters without a name: programs that read the file get something meaningless. */
const NAMELESS = /[\p{Co}\uFFFD]/gu;
const isReadable = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);
const reversed = (text: string): string => [...text].reverse().join("");

/** Tells whether a replacement only repeats what is printed. Accents, case and signs make no difference, a point in a number does. */
function saysSame(text: string, printed: string): boolean {
  const plain = (some: string) => some.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const numbers = (some: string) => (some.normalize("NFKC").match(/\p{N}+/gu) ?? []).join(" ");
  // Some programs write Arabic and Hebrew letters from left to right.
  return [printed, reversed(printed)].some((some) => plain(some) === plain(text) && numbers(some) === numbers(text));
}

/** Browsers name some signs, for example hyphens and figures of equal width, only in a replacement. */
function takeNames(text: string, letters: DrawnPart["letters"]): boolean {
  const signs = letters.length === 1 && LIGATURE.test(text) ? [text] : text.match(/\P{M}\p{M}*/gu) ?? [];
  if (signs.length !== letters.length) return false;
  let isTaken = false;
  letters.forEach((letter, index) => {
    if (letter.text.search(NAMELESS) === -1 || !/^[\p{L}\p{N}\p{P}\p{S}]/u.test(signs[index]!)) return;
    letter.text = signs[index]!;
    isTaken = true;
  });
  return isTaken;
}

/** Compares each replacement in the drawing commands with the letters printed in its place. */
export class ReplacementCheck {
  readonly #compared: Replacement[] = [];
  readonly #used = new Set<MarkedStream>();
  /** A page has other parts than this search found, or a replacement leaves printed words out. */
  #isUnclear = false;

  constructor(private readonly found: FoundEntries) {}

  /** `drawn` has the parts of the page itself and then those of each form on it. Letters without a name get one. */
  comparePage(page: number, [own, ...forms]: readonly (readonly DrawnPart[])[]): void {
    const { streams, contentsOf } = this.found;
    const isSame = (drawn: readonly DrawnPart[], parts: readonly MarkedPart[]) =>
      drawn.length === parts.length && drawn.every(({ tag }, index) => tag === parts[index]!.tag);
    const contents = contentsOf(page).flatMap((id) => streams.filter((stream) => stream.id === id).slice(-1));
    if (own && isSame(own, contents.flatMap(({ parts }) => parts))) this.#compare(own, contents);
    else this.#isUnclear = true;
    for (const form of forms) {
      const known = streams.filter(({ isForm, parts }) => isForm && parts.length > 0 && isSame(form, parts));
      const fresh = known.filter((stream) => !this.#used.has(stream));
      const isFitting = ({ parts }: MarkedStream) => parts.every(({ replacement }, index) => !replacement || saysSame(replacement, printedIn(form[index]!)));
      const match = fresh.find(isFitting) ?? known.find(isFitting) ?? fresh[0] ?? known[0];
      if (match) this.#compare(form, [match]);
    }
  }

  #compare(drawn: readonly DrawnPart[], streams: readonly MarkedStream[]): void {
    for (const stream of streams) this.#used.add(stream);
    streams.flatMap(({ parts }) => parts).forEach(({ replacement }, index) => {
      if (replacement === null) return;
      const printed = printedIn(drawn[index]!);
      const isTaken = takeNames(replacement, drawn[index]!.letters);
      if (isReadable(replacement)) this.#compared.push({ text: replacement, printed, isTaken });
      // A single letter can be a bullet of a symbol font.
      else if (letterCount(printed) > 1) this.#isUnclear = true;
    });
  }

  /** After the last page. */
  report(visibleText: string): ReplacementReport {
    const isFound = shownIn(visibleText);
    const isShown = (text: string) => isFound(text) || isFound(reversed(text));
    const hasNumber = (text: string) => /\p{N}/u.test(text);

    const wrong = this.#compared.filter(({ text, printed, isTaken }) => !isTaken && !saysSame(text, printed));
    // A sign without a name says nothing that a replacement could contradict, unless the replacement says a lot more.
    const unnamed = wrong.filter(({ text, printed }) => text.split(/\s+/).length <= (printed.match(NAMELESS) ?? []).length);
    const others = wrong.filter((replacement) => !unnamed.includes(replacement));
    // A wrong character for a single letter is a flaw of the program and no message. Many of them could be one.
    const isFlaw = ({ text, printed }: Replacement) => !hasNumber(text) && isShown(text) && (letterCount(text) <= 3 || !isReadable(printed));
    const flaws = others.filter((replacement) => isFlaw(replacement) && !LIGATURE.test(replacement.text));

    // Without a known place, all that is left is to look for the words anywhere.
    const unused = this.found.streams.filter((stream) => !this.#used.has(stream))
      .flatMap(({ parts }) => parts.flatMap(({ replacement }) => (replacement && isReadable(replacement) ? [replacement] : [])));
    const loose = [...unused, ...this.found.entries.flatMap(({ key, text }) => (key === "ActualText" ? [text] : []))];
    // A changed number is short, and its digits often stand somewhere else as well.
    const isShortNumber = (text: string) => hasNumber(text) && letterCount(text) <= 6;
    const isPrinted = (text: string) => isShown(text) && (!isShortNumber(text) || visibleText.includes(text));

    const unseen = [...others.filter((replacement) => !isFlaw(replacement)).map(({ text }) => text), ...loose.filter((text) => !isPrinted(text))].join(" ");
    return {
      unseen: letterCount(unseen) >= 3 || hasNumber(unseen) ? unseen : "",
      unnamed: unnamed.map(({ text }) => text).join(" "),
      isOpen: this.#isUnclear || unnamed.length > 0 || this.#compared.some(({ isTaken }) => isTaken)
        || flaws.some(({ text }) => letterCount(text) > 3) || letterCount(flaws.map(({ text }) => text).join("")) >= 12
        || unused.length > 0 || loose.some(isShortNumber) || loose.length >= 3 && letterCount(loose.join("")) >= 12 && !isShown(loose.join("")),
    };
  }
}

const printedIn = ({ letters }: DrawnPart): string => letters.map(({ text }) => text).join("");
