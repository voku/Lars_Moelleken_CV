/** Pictures and drawings that are part of a web page, written into an address. */

export function decodeData(url: string): string {
  const [head = "", ...rest] = url.split(",");
  // Browsers leave a sign as it is that stands for nothing.
  const text = rest.join(",").replace(/(?:%[0-9a-f]{2})+/gi, (signs) => {
    try {
      return decodeURIComponent(signs);
    } catch {
      return signs.replace(/%(..)/g, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
    }
  });
  try {
    return /;\s*base64/i.test(head) ? atob(text) : text;
  } catch {
    return url;
  }
}

/** Browsers read `@\6b eyframes` as `@keyframes`. */
const unescaped = (css: string): string => css.replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_, code: string | undefined, sign: string) => (code ? String.fromCodePoint(Math.min(Number.parseInt(code, 16), 0x10ffff)) : sign));

/** Number of pictures in a GIF file. */
function framesOf(bytes: string): number {
  const at = (place: number) => bytes.charCodeAt(place) || 0;
  const colors = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  let count = 0;
  let place = 13 + colors(at(10));
  while (place < bytes.length) {
    const kind = at(place);
    if (kind === 0x2c) {
      count += 1;
      place += 11 + colors(at(place + 9));
    } else if (kind === 0x21) place += 2;
    else break;
    while (at(place) > 0) place += at(place) + 1;
    place += 1;
  }
  return count;
}

/** Pictures that can change while one looks at them, for example a second one that covers what the first one shows. */
export function isMoving(url: string, depth = 0): boolean {
  if (!/^data:/i.test(url)) return false;
  const data = decodeData(url);
  // What a file is called does not matter to a browser.
  if (data.startsWith("GIF8")) return framesOf(data) > 1;
  if (/^(?:RIFF|\x89PNG)/.test(data)) return /ANIM|acTL/.test(data);
  if (data.slice(4, 8) === "ftyp") return data.slice(8, 64).includes("avis");
  if (!/svg/i.test(url.slice(0, 40)) && !data.includes("<svg")) return false;
  const drawing = new DOMParser().parseFromString(data, "image/svg+xml");
  return [...drawing.querySelectorAll("*")].some((element) => /^(?:animate|set$)/.test(element.localName)
    || element.localName === "style" && /@(?:(?:-\w+-)?keyframes|starting-style)/i.test(unescaped(element.textContent!))
    || [...element.attributes].some(({ value }) => depth < 3 && [...value.matchAll(/data:image\/[^"')]+/gi)].some(([inner]) => isMoving(inner, depth + 1))));
}

/** Text in a drawing that is written into an address. */
export function drawnText(url: string): string {
  const drawing = new DOMParser().parseFromString(decodeData(url.replace(/\\(["'])/g, "$1")), "text/html").body;
  drawing.querySelectorAll("style,script").forEach((part) => part.remove());
  return drawing.textContent!;
}
