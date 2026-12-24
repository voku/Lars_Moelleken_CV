import { hasLookalikes, stripInvisible } from "./text";
import { UnreadableFileError, type Inspection, type LimitId } from "./types";

const MAX_BYTES = 25_000_000;
const HTML = /<(?:!doctype html|html|head|body|main|div|section|article|p|h1|ul|table|span)\b/i;

function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  // Word files, pictures and other binary formats contain zero bytes. Text does not.
  if (bytes.subarray(0, 4096).includes(0)) throw new UnreadableFileError("unsupported");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function isPdf(bytes: Uint8Array): boolean {
  return new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
}

async function inspectRaw(data: ArrayBuffer): Promise<Inspection> {
  const bytes = new Uint8Array(data);
  if (bytes.length > MAX_BYTES) throw new UnreadableFileError("too_large");
  // Both readers are loaded only when a file needs them.
  if (isPdf(bytes)) return (await import("./pdf")).inspectPdf(data);
  const text = decodeText(bytes);
  if (!text.trim()) throw new UnreadableFileError("empty");
  if (HTML.test(text)) return (await import("./html")).inspectHtml(text);
  return { kind: "text", visibleText: text.replace(/\r\n?/g, "\n").trim(), hidden: [], side: [], limits: [] };
}

/** Separates what a person can read in a file from what only a machine finds in it. Nothing leaves this computer. */
export async function inspectFile(data: ArrayBuffer): Promise<Inspection> {
  const found = await inspectRaw(data);
  const { text, hidden } = stripInvisible(found.visibleText);
  const limits: LimitId[] = hasLookalikes(text) ? [...found.limits, "lookalikes"] : [...found.limits];
  return { ...found, visibleText: text, hidden: [...found.hidden, ...hidden], limits };
}
