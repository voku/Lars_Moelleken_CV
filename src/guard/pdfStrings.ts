/**
 * PDF files can carry a second text for what they print: `/ActualText` replaces the printed words when software
 * reads the page, `/Alt` describes a picture. pdf.js does not hand these out, so they are searched in the file.
 */
export interface TextEntry {
  readonly key: "ActualText" | "Alt";
  readonly text: string;
}

export interface FoundEntries {
  readonly entries: readonly TextEntry[];
  /** For each part of the file the replacements in it, in order, single signs included. */
  readonly replacements: readonly (readonly string[])[];
  readonly isProtected: boolean;
  /** A part of the file is packed in a way this search does not know, or an entry has a form it cannot follow. */
  readonly isIncomplete: boolean;
}

const MAX_STREAM = 30_000_000;
const ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };
const GAP = String.raw`(?:\s|%[^\r\n]*[\r\n])*`;

/** Names can have any letter written as a number, for example `/Actual#54ext`. */
const named = (word: string): string =>
  `${[...word].map((char) => `(?:${char}|#${char.charCodeAt(0).toString(16)})`).join("")}(?![^\\s()<>[\\]{}/%])`;
const plainName = (name: string): string => name.replace(/#([0-9a-f]{2})/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)));

const ENTRY = new RegExp(`/(${named("ActualText")}|${named("Alt")})${GAP}`, "gi");
const FILTER = new RegExp(`/${named("Filter")}${GAP}(\\[[^\\]]*\\]|/[^\\s()<>[\\]{}/%]+|\\d+\\s+\\d+\\s+R)?`, "i");
const ENCRYPT = new RegExp(`/${named("Encrypt")}${GAP}(?:\\d+\\s+\\d+\\s+R|<<)`, "i");
const PICTURE_FILTER = /^(?:DCT|JPX|CCITTFax|JBIG2)/;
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

/** Reads the string at a position. Brackets inside it only need a backslash if they have no partner. */
function stringAt(source: string, start: number): string | null {
  if (source[start] === "<" && source[start + 1] !== "<") {
    const end = source.indexOf(">", start);
    return end === -1 ? null : fromHex(source.slice(start, end));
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
    if (char === ")" && (depth -= 1) === 0) return text;
    text += char;
  }
  return null;
}

async function inflate(packed: string): Promise<string> {
  const reader = new Blob([bytesOf(packed)]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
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
  if (ENCRYPT.test(file)) return { entries: [], replacements: [], isProtected: true, isIncomplete: false };

  const sources = [file];
  let isIncomplete = false;
  for (const match of file.matchAll(/stream\r?\n/g)) {
    if (file.startsWith("end", match.index - 3)) continue;
    const head = file.slice(file.lastIndexOf("obj", match.index) + 3, match.index);
    const filter = FILTER.exec(head);
    if (!filter) continue;
    const filters = [...(filter[1] ?? "").matchAll(/\/([^\s()<>[\]{}/%]+)/g)].map(([, name]) => plainName(name!));
    // Pictures. The words of a page cannot be packed like this.
    if (filters.some((name) => PICTURE_FILTER.test(name))) continue;
    const start = match.index + match[0].length;
    const end = file.indexOf("endstream", start);
    const packed = file.slice(start, end === -1 ? undefined : end);
    // Unpacking every picture takes long. The label alone could be a lie, but real ones do not start with plain letters.
    if (PICTURE_OR_FONT.test(head) && /[^\t\r\n -~]/.test((await unpack(packed.slice(0, 4096), filters) ?? "\0").slice(0, 1000))) continue;
    const text = filters.length > 0 ? await unpack(packed, filters) : null;
    if (text === null) isIncomplete = true;
    else sources.push(text);
  }

  /** The string an entry points to, in the file itself or among the objects packed into a stream. */
  const lookUp = (id: string): string | null => {
    for (const { index, 0: match } of [...file.matchAll(new RegExp(`(?<!\\d)${id}\\s+\\d+\\s+obj${GAP}`, "g"))].reverse()) {
      const text = stringAt(file, index + match.length);
      if (text !== null) return text;
    }
    for (const source of sources.slice(1)) {
      const list = /^\s*\d+(?:\s+\d+)+/.exec(source)?.[0];
      const numbers = list?.trim().split(/\s+/) ?? [];
      const at = numbers.findIndex((number, index) => index % 2 === 0 && number === id);
      if (at === -1) continue;
      // Positions count from the end of this list, give or take the space after it.
      const first = source.slice(list!.length).search(/\S/) + list!.length;
      const text = stringAt(source, first + Number(numbers[at + 1]));
      if (text !== null) return text;
    }
    return null;
  };

  const entries: TextEntry[] = [];
  const replacements: string[][] = [];
  for (const source of sources) {
    const own: string[] = [];
    replacements.push(own);
    for (const match of source.matchAll(ENTRY)) {
      const start = match.index + match[0].length;
      const reference = /^(\d+)\s+\d+\s+R/.exec(source.slice(start, start + 30))?.[1];
      const raw = reference ? lookUp(reference) : stringAt(source, start);
      if (raw === null) {
        isIncomplete = true;
        continue;
      }
      const text = decodeText(raw).trim();
      const key = plainName(match[1]!).length === 3 ? "Alt" : "ActualText";
      if (key === "ActualText") own.push(text);
      if (/[\p{L}\p{N}]/u.test(text)) entries.push({ key, text });
    }
  }
  return { entries, replacements, isProtected: false, isIncomplete };
}
