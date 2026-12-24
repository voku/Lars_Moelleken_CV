import { hasLookalikes, stripInvisible } from "./text";
import { MAX_BYTES, UnreadableFileError, type HiddenText, type Inspection, type LimitId, type SideText } from "./types";

/** What an HTML file starts with, after comments. Text that only mentions a tag somewhere does not. */
const HTML_START = /^\s*(?:<!--[\s\S]*?-->\s*|<\?xml[^>]*>\s*)*<(?:!doctype\s+html|(?:html|head|body|meta|title|style|link|script|template|base|main|header|nav|footer|div|section|article|aside|p|h[1-6]|ul|ol|dl|table|form|span|font|center|b|i|u|em|strong|a|img|svg|pre|br|hr|blockquote|details|iframe)\b)/i;
/** Pasted source can start in the middle. Then it needs a tag that is opened, has attributes and is closed again. */
const HTML_INSIDE = /<([a-z][a-z0-9]*)\s+(?:style|class|hidden|href|id)\b[^<>]*>[^]{0,5000}?<\/\1\s*>/i;
/** Other formats that are written in plain letters: RTF, PostScript and mails or web archives. */
const OTHER_FORMAT = /^\s*(?:\{\\rtf|%!PS|MIME-Version:)/i;

export interface FileHints {
  readonly name?: string;
}

/** In these, plain letters can mean something else, so a file has to be read the way it says, mistakes included. */
const TWO_BYTES = /^(?:iso-2022-jp|gb18030|gbk|big5|euc-jp|euc-kr|shift_jis)$/;
/** Browsers show nothing of a file that says it is written in one of these. */
const REFUSED = /^(?:iso-2022-(?:kr|cn(?:-ext)?)|hz-gb-2312|csiso2022kr|replacement)$/i;

/** The character set a web page names for itself, as browsers look for it. */
function namedCharset(bytes: Uint8Array): string {
  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).replace(/<!--[^]*?-->/g, "");
  const name = /(?:<meta\b[^>]*?\bcharset|<\?xml\b[^>]*?\bencoding)\s*=\s*["']?\s*([\w:-]+)/i.exec(start)?.[1] ?? "";
  if (REFUSED.test(name)) throw new UnreadableFileError("unsupported");
  try {
    // Every character set has many names.
    return new TextDecoder(name).encoding;
  } catch {
    return "windows-1252";
  }
}

function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  // Word files, pictures and other binary formats contain zero bytes. Text does not.
  if (bytes.subarray(0, 4096).includes(0)) throw new UnreadableFileError("unsupported");
  const isMarked = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const named = isMarked ? "utf-8" : namedCharset(bytes);
  if (TWO_BYTES.test(named)) return new TextDecoder(named).decode(bytes);
  // Many files in UTF-8 still name an older one.
  for (const charset of ["utf-8", named]) {
    try {
      return new TextDecoder(charset, { fatal: true }).decode(bytes);
    } catch {
      // Not this one.
    }
  }
  return new TextDecoder("windows-1252").decode(bytes);
}

function isPdf(bytes: Uint8Array): boolean {
  return new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
}

function isHtml(text: string, name: string): boolean {
  if (/\.(?:x?html?|xht)$/i.test(name)) return true;
  if (/\.(?:txt|md|markdown)$/i.test(name)) return /^\s*<(?:!doctype\s+html|html)\b/i.test(text);
  return HTML_START.test(text) || HTML_INSIDE.test(text);
}

async function inspectRaw(data: ArrayBuffer, { name = "" }: FileHints): Promise<Inspection> {
  const bytes = new Uint8Array(data);
  if (bytes.length > MAX_BYTES) throw new UnreadableFileError("too_large");
  // Both readers are loaded only when a file needs them.
  if (isPdf(bytes)) return (await import("./pdf")).inspectPdf(data);
  const text = decodeText(bytes);
  if (!text.trim()) throw new UnreadableFileError("empty");
  if (OTHER_FORMAT.test(text)) throw new UnreadableFileError("unsupported");
  if (isHtml(text, name)) return (await import("./html")).inspectHtml(text, /\.xht(?:ml)?$/i.test(name));
  return { kind: "text", visibleText: text.replace(/\r\n?/g, "\n").trim(), hidden: [], side: [], limits: [] };
}

/** Separates what a person can read in a file from what only a machine finds in it. Nothing leaves this computer. */
export async function inspectFile(data: ArrayBuffer, hints: FileHints = {}): Promise<Inspection> {
  const found = await inspectRaw(data, hints);
  const smuggled: HiddenText[] = [];
  const clean = (text: string): string => {
    const { text: rest, hidden } = stripInvisible(text);
    smuggled.push(...hidden);
    return rest;
  };
  const visibleText = clean(found.visibleText);
  const hidden = found.hidden.map((entry): HiddenText => ({ ...entry, text: clean(entry.text) }));
  const side = found.side.map((entry): SideText => ({ ...entry, text: clean(entry.text) })).filter(({ text }) => text.trim());
  const limits: LimitId[] = hasLookalikes(visibleText) ? [...found.limits, "lookalikes"] : [...found.limits];
  return { ...found, visibleText, hidden: [...hidden, ...smuggled], side, limits };
}
