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

/** The character set a web page names for itself, as browsers look for it. */
function namedCharset(bytes: Uint8Array): string {
  return /charset\s*=\s*["']?\s*([\w-]+)/i.exec(new TextDecoder("latin1").decode(bytes.subarray(0, 1024)))?.[1] ?? "windows-1252";
}

function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  // Word files, pictures and other binary formats contain zero bytes. Text does not.
  if (bytes.subarray(0, 4096).includes(0)) throw new UnreadableFileError("unsupported");
  for (const charset of ["utf-8", namedCharset(bytes)]) {
    try {
      return new TextDecoder(charset, { fatal: true }).decode(bytes);
    } catch {
      // Not this one, or an unknown name.
    }
  }
  return new TextDecoder("windows-1252").decode(bytes);
}

function isPdf(bytes: Uint8Array): boolean {
  return new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
}

function isHtml(text: string, name: string): boolean {
  if (/\.x?html?$/i.test(name)) return true;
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
  if (isHtml(text, name)) return (await import("./html")).inspectHtml(text);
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
