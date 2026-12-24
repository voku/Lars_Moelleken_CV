/**
 * PDF files can carry a second text for what they print: `/ActualText` replaces the printed words when software
 * reads the page, `/Alt` describes a picture. pdf.js does not hand these out, so they are searched in the file.
 */
export interface TextEntry {
  readonly key: "ActualText" | "Alt";
  readonly text: string;
}

const MAX_STREAM = 30_000_000;
const ENTRY = /\/(ActualText|Alt)\s*(\((?:\\[\s\S]|[^\\()])*\)|<[0-9A-Fa-f\s]*>)/g;
const ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };

/** One character per byte, so patterns can be searched in binary data. */
function binaryString(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 32_768) text += String.fromCharCode(...bytes.subarray(at, at + 32_768));
  return text;
}

function decode(token: string): string {
  const bytes = token.startsWith("<")
    ? (token.replace(/[^0-9A-Fa-f]/g, "").match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16))
    : [...token.slice(1, -1).replace(/\\(\r\n|[0-7]{1,3}|[\s\S])/g, (_, code: string) => {
      if (/^[0-7]/.test(code)) return String.fromCharCode(Number.parseInt(code, 8) & 255);
      return /[\r\n]/.test(code) ? "" : ESCAPES[code] ?? code;
    })].map((char) => char.charCodeAt(0));
  const data = Uint8Array.from(bytes);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder("utf-16be").decode(data.subarray(2));
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder("utf-16le").decode(data.subarray(2));
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) return new TextDecoder().decode(data.subarray(3));
  return new TextDecoder("windows-1252").decode(data);
}

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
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

export async function textEntries(data: ArrayBuffer): Promise<{ readonly entries: readonly TextEntry[]; readonly isProtected: boolean }> {
  const bytes = new Uint8Array(data);
  const file = binaryString(bytes);
  // Texts of protected files are encrypted. pdf.js can open such a file, but this search cannot read it.
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(file)) return { entries: [], isProtected: true };
  const sources = [file];
  for (const match of file.matchAll(/stream\r?\n/g)) {
    if (file.startsWith("end", match.index - 3)) continue;
    const head = file.slice(Math.max(0, match.index - 1000), match.index);
    const own = head.slice(head.lastIndexOf(" obj") + 1);
    if (!own.includes("Flate") && !own.includes("/Fl") || /\/Subtype\s*\/Image|\/Length1\b/.test(own)) continue;
    const start = match.index + match[0].length;
    const end = file.indexOf("endstream", start);
    if (end !== -1) sources.push(await inflate(bytes.slice(start, end)));
  }
  const entries = sources.flatMap((source) => [...source.matchAll(ENTRY)].map((match): TextEntry => (
    { key: match[1] as TextEntry["key"], text: decode(match[2]!).trim() })));
  return { entries: entries.filter(({ text }) => /[\p{L}\p{N}]/u.test(text)), isProtected: false };
}
