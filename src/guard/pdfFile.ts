/** Writes small PDF files by hand: the example on the CV-Check page and test files with tricks that ordinary programs do not produce. */

export interface PdfPageSource {
  /** Drawing commands in PDF syntax. `/F1` is Helvetica, `/F2` Times. */
  readonly content: string;
  /** More entries for the page's resources, for example `/ExtGState << … >>`. */
  readonly resources?: string;
  /** More entries for the page itself. */
  readonly entries?: string;
}

export interface PdfSource {
  readonly pages: readonly PdfPageSource[];
  readonly info?: string;
  /** Extra objects, numbered from 100. Use `100 0 R` in `resources` to refer to the first one. */
  readonly objects?: readonly string[];
  /** More entries for the document catalog. */
  readonly catalog?: string;
}

export function pdfFile({ pages, info = "", objects = [], catalog = "" }: PdfSource): Uint8Array<ArrayBuffer> {
  const all = new Map<number, string>([
    [1, `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`],
    [2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${10 + index * 2} 0 R`).join(" ")}] >>`],
    [3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"],
    [4, "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>"],
    [5, `<< ${info} >>`],
  ]);
  pages.forEach(({ content, resources = "", entries = "" }, index) => {
    const id = 10 + index * 2;
    all.set(id, `<< /Type /Page /Parent 2 0 R ${entries.includes("/MediaBox") ? "" : "/MediaBox [0 0 595 842]"} ${entries} /Contents ${id + 1} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> ${resources} >> >>`);
    all.set(id + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  objects.forEach((object, index) => all.set(100 + index, object));

  let file = "%PDF-1.7\n";
  const offsets = new Map<number, number>();
  for (const [id, body] of all) {
    offsets.set(id, file.length);
    file += `${id} 0 obj\n${body}\nendobj\n`;
  }
  const start = file.length;
  file += "xref\n0 1\n0000000000 65535 f \n";
  for (const [id, offset] of offsets) file += `${id} 1\n${String(offset).padStart(10, "0")} 00000 n \n`;
  file += `trailer\n<< /Size ${Math.max(...all.keys()) + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Uint8Array.from(file, (char) => char.charCodeAt(0));
}

/** One line of text at a position, in points from the lower left corner. */
export function textAt(x: number, y: number, text: string, { font = "F1", size = 11, before = "" } = {}): string {
  return `BT ${before} /${font} ${size} Tf ${x} ${y} Td (${text.replace(/[\\()]/g, "\\$&")}) Tj ET`;
}
