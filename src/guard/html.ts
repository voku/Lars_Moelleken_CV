import { Drawing, groundOwner, printsOf, type Passage, type Print, type Prints, type Word } from "./htmlPicture";
import { rulesOf } from "./htmlRules";
import { FORM_VALUES, MAX_RIGHT, settle, WINDOW, type Settled } from "./htmlSettle";
import { speaksToMachine } from "./instructions";
import { BoxIndex, overlapShare, type Box } from "./ink";
import { letterCount, shownIn } from "./text";
import type { HiddenReason, HiddenText, Inspection, LimitId, SideText } from "./types";
import { BLOCK_DISPLAY, hiddenReason, NON_CONTENT } from "./visibility";

/** Nothing is loaded from other servers and no script runs, so a checked page cannot do or report anything. */
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
/** More than any CV has. What comes after is cut off. */
const MAX_WORDS = 10_000;
const MAX_ELEMENTS = 20_000;
/** Nobody scrolls on after this many empty windows. */
const MAX_EMPTY = 3 * WINDOW.height;
/** The browser shows a drawing instead of the text in these. */
const REPLACED = "progress,meter,annotation,annotation-xml";
/** Letters set closer than this part of their size stand on top of each other. */
const MIN_ADVANCE = 0.15;
/** Room between two texts, as part of the height of the line, that a reader takes for a space. */
const MIN_ROOM = 0.12;
const EXTERNAL = /url\((?!["']?(?:data:|#))|image-set\(\s*["'](?!data:)/i;

/** A form lets its fields, and a document its forms and pictures, replace functions of the same name. */
const isClobbering = (name: string): boolean => name in HTMLFormElement.prototype || name in Document.prototype;

/** Rules of the browser for the whole page that this check takes out. Then a normal tab may show something else. */
const STEERING = [
  ["refresh", /url/i], ["content-security-policy", /-src|sandbox/i], ["default-style", /./],
] as const;

/**
 * Takes out what could reach other servers in spite of the policy (some links do), what shows only without
 * scripts, and names that could mislead this check. The elements stay, because rules of the page can count them.
 * Returns true if the page may look different after that.
 */
function disarm(source: Document): boolean {
  const styles = [...source.querySelectorAll("style")].map(({ textContent }) => textContent).join("\n");
  let isUnsure = source.querySelector("[autofocus]") !== null && /:focus/.test(styles);
  source.querySelectorAll("[autofocus]").forEach((element) => element.removeAttribute("autofocus"));
  for (const meta of source.querySelectorAll("meta[http-equiv]")) {
    const name = meta.getAttribute("http-equiv")!.trim().toLowerCase();
    const content = meta.getAttribute("content") ?? "";
    isUnsure ||= STEERING.some(([rule, isStrict]) => rule === name && isStrict.test(content)) || name === "content-language" && /:lang\(/i.test(styles);
  }
  for (const element of source.querySelectorAll("script,link,base,meta,iframe,frame")) {
    for (const { name } of [...element.attributes]) if (/^(?:src|srcdoc|href|xlink:href|rel|target|http-equiv|type|imagesrcset)$/i.test(name)) element.removeAttribute(name);
    if (element.localName === "script") {
      element.setAttribute("type", "text/plain");
      element.textContent = "";
    }
  }
  source.querySelectorAll("noscript,noframes,canvas").forEach((element) => element.replaceChildren());
  const comments = source.createTreeWalker(source, NodeFilter.SHOW_COMMENT);
  const notes: Node[] = [];
  while (comments.nextNode()) notes.push(comments.currentNode);
  for (const note of notes) note.parentNode!.removeChild(note);

  for (const element of source.querySelectorAll("*")) {
    for (const { name, value } of [...element.attributes]) {
      if (!/^(?:id|name)$/.test(name) || !isClobbering(value) || !/^(?:form|img|iframe|embed|object|input|button|select|textarea|fieldset|output)$/.test(element.localName)) continue;
      element.setAttribute(name, `field-${value}`);
      isUnsure ||= styles.includes(value) || /\[\s*(?:id|name)\b/i.test(styles);
    }
    if (element.localName !== "marquee") continue;
    // Moving text would stand somewhere else in each drawing.
    const plain = source.createElement("div");
    for (const { name, value } of element.attributes) if (/^[A-Za-z_][\w.-]*$/.test(name)) plain.setAttribute(name, value);
    plain.append(...element.childNodes);
    element.replaceWith(plain);
    isUnsure = true;
  }
  return isUnsure;
}

/** Cuts off the end of a giant page. Returns true if there was one. */
function shorten(source: Document): boolean {
  const walker = source.createTreeWalker(source.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let words = 0;
  let elements = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === Node.ELEMENT_NODE) elements += 1;
    else words += node.nodeValue!.match(/\S{1,24}/g)?.length ?? 0;
    if (words <= MAX_WORDS && elements <= MAX_ELEMENTS) continue;
    const rest = source.createRange();
    rest.setStartBefore(node);
    rest.setEndAfter(source.body.lastChild!);
    rest.deleteContents();
    return true;
  }
  return false;
}

async function openQuietly<T>(source: Document, isOld: boolean, use: (doc: Document) => Promise<T> | T): Promise<T> {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${WINDOW.width}px;height:${WINDOW.height}px;border:0;color-scheme:light`;
  const loaded = new Promise<void>((resolve) => frame.addEventListener("load", () => resolve(), { once: true }));
  // A frame without a page follows the rules for old pages.
  if (!isOld) frame.srcdoc = "<!doctype html>";
  document.body.append(frame);
  try {
    await loaded;
    const doc = frame.contentDocument!;
    const policy = doc.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = POLICY;
    doc.head.append(policy);
    // Moved over as it is. Written down and read again, a page can turn into another one.
    doc.replaceChild(doc.importNode(source.documentElement, true), doc.documentElement);
    if (!doc.body) return await use(doc);
    // Parts with an inner page of their own. Only the parser would set them up.
    for (const template of doc.querySelectorAll<HTMLTemplateElement>("template[shadowrootmode]")) {
      try {
        template.parentElement!.attachShadow({ mode: "open" }).append(template.content);
      } catch {
        // Not every element can have one, and none can have two.
      }
    }
    const ready = Promise.all([doc.fonts.ready, ...[...doc.images].map((image) => image.decode().catch(() => undefined))]);
    await Promise.race([ready, new Promise((resolve) => setTimeout(resolve, 3000))]);
    return await use(doc);
  } finally {
    frame.remove();
  }
}

type Token = "space" | "break" | Passage;

/** Texts of the page in the order of the file, cut into words. */
function readTokens(doc: Document, view: Window): Token[] {
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const found: ("space" | "break" | { readonly node: Text; readonly element: Element })[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node instanceof doc.defaultView!.Element) {
      if (node.localName === "br" && node.getClientRects().length > 0) found.push("break");
      continue;
    }
    const element = node.parentElement;
    if (!element || element.closest(`${NON_CONTENT},${FORM_VALUES},${REPLACED}`)) continue;
    const { data } = node as Text;
    found.push(data.trim() ? { node: node as Text, element } : data.includes("\n") && keepsBreaks(view.getComputedStyle(element)) ? "break" : "space");
  }
  const range = doc.createRange();
  return found.map((entry): Token => {
    if (typeof entry === "string") return entry;
    const words: Word[] = [];
    // Long runs without a space, as in Japanese, are cut as well.
    for (const { index, 0: text } of entry.node.data.matchAll(/\S{1,24}/gu)) {
      range.setStart(entry.node, index);
      range.setEnd(entry.node, index + text.length);
      const boxes = [...range.getClientRects()].filter(({ width, height }) => width > 0 && height > 0).map(({ left, top, right, bottom }) => ({ left, top, right, bottom }));
      words.push({ text, boxes, start: index });
    }
    return { ...entry, words };
  });
}

const REASONS: Readonly<Record<Exclude<Print, "clear">, HiddenReason>> = { none: "no_mark", faint: "low_contrast", cut: "clipped" };
const hasLetters = ({ text }: Word): boolean => /[\p{L}\p{N}]/u.test(text);

const keepsBreaks = ({ whiteSpace }: CSSStyleDeclaration): boolean => /^(?:pre|break-spaces)/.test(whiteSpace);

/**
 * Things from other servers, which this check does not load. Nobody knows what they cover or what stands on them.
 * Panes that change what is behind them are missing in the picture. Null as value: also counts for text on it.
 */
function unknownBoxes(doc: Document, view: Window): BoxIndex<Element | null> {
  const boxes = new BoxIndex<Element | null>();
  const isExternal = ({ backgroundImage, maskImage, borderImageSource, content, filter }: CSSStyleDeclaration) => EXTERNAL.test(`${backgroundImage} ${maskImage} ${borderImageSource} ${content} ${filter}`);
  const owner = groundOwner(doc, view);
  if (owner && isExternal(view.getComputedStyle(owner))) boxes.add({ left: 0, top: 0, right: 2 * WINDOW.width, bottom: doc.documentElement.scrollHeight }, null);
  for (const element of doc.body.querySelectorAll("*")) {
    const isUnknown = element.matches("iframe,frame,object,embed,video,img:not([src^='data:' i]),image:not([href^='data:' i])")
      || [null, "::before", "::after"].some((part) => isExternal(view.getComputedStyle(element, part)));
    const isPane = (part: string | null) => !/^(?:none)?$/.test(view.getComputedStyle(element, part).backdropFilter);
    const isPaneOnText = ["::before", "::after"].some((part) => isPane(part) && !view.getComputedStyle(element, part).zIndex.startsWith("-"));
    if (!isUnknown && !isPaneOnText && !isPane(null)) continue;
    for (const { left, top, right, bottom, width, height } of element.getClientRects()) {
      // A picture has no size until it is loaded. Laid over the page, it could cover anything.
      const isOpen = isUnknown && Math.min(width, height) < 24 && /absolute|fixed/.test(view.getComputedStyle(element).position);
      boxes.add(isOpen ? { left, top, right: left + WINDOW.width, bottom: top + WINDOW.height } : { left, top, right, bottom }, isUnknown || isPaneOnText ? null : element);
    }
  }
  return boxes;
}

/** Where the page ends for a person who scrolls on until there is nothing for a long time. */
function lowerEnd(doc: Document, passages: readonly Passage[]): number {
  const boxes = [...passages.flatMap(({ words }) => words.flatMap(({ boxes }) => boxes)), ...[...doc.body.querySelectorAll("img,svg,video,canvas")].map((element) => element.getBoundingClientRect())]
    .map(({ top, bottom }) => ({ top, bottom })).sort((a, b) => a.top - b.top);
  let end: number = WINDOW.height;
  for (const { top, bottom } of boxes) {
    if (top > end + MAX_EMPTY) break;
    end = Math.max(end, bottom);
  }
  return end;
}

/**
 * Files without a doctype follow older rules: colours need no `#`, lengths no unit, and class names match in
 * capitals and small letters. Writes the page down in a way that means the same by the newer rules.
 */
function modernize(doc: Document): void {
  const view = doc.defaultView!;
  const written: (readonly [HTMLElement, string, string])[] = [];
  const keep = (element: HTMLElement, ...names: string[]) => { for (const name of names) written.push([element, name, view.getComputedStyle(element).getPropertyValue(name)]); };
  // Tables take their letters from the page and not from what is around them.
  for (const table of doc.querySelectorAll("table")) keep(table, "color", "font-size", "font-style", "font-weight", "font-variant", "white-space", "text-align");
  // A part of a height counts even if nobody said of what.
  const heights = ["height", "min-height", "max-height"];
  const isPart = (style: CSSStyleDeclaration) => heights.some((name) => style.getPropertyValue(name).includes("%"));
  const parts = [...doc.querySelectorAll<HTMLElement>("[style*='%'],[height$='%']")].filter((element) => isPart(element.style) || element.hasAttribute("height"));
  for (const rule of rulesOf(doc)) if ("selectorText" in rule && isPart((rule as CSSStyleRule).style)) parts.push(...findAll(doc, String(rule.selectorText)));
  for (const element of new Set(parts)) if (element !== doc.body && element !== doc.documentElement) keep(element, "height");

  for (const element of doc.querySelectorAll<HTMLElement>("[style]")) element.setAttribute("style", element.style.cssText);
  for (const element of doc.querySelectorAll("[class],[id]")) for (const name of ["class", "id"]) if (element.hasAttribute(name)) element.setAttribute(name, element.getAttribute(name)!.toLowerCase());
  for (const rule of rulesOf(doc)) {
    if ("selectorText" in rule) rule.selectorText = String(rule.selectorText).replace(/\[[^\]]*\]|"[^"]*"|[.#](?:\\.|[\w-]|[^\0-\x7f])+/g, (match) => (/^[.#]/.test(match) ? match.toLowerCase() : match));
  }
  for (const style of doc.querySelectorAll("style")) if (style.sheet) style.textContent = [...style.sheet.cssRules].map(({ cssText }) => cssText).join("\n");
  for (const [element, name, value] of written) element.style.setProperty(name, value, "important");
}

function findAll(doc: Document, selector: string): HTMLElement[] {
  try {
    return [...doc.querySelectorAll<HTMLElement>(selector)];
  } catch {
    return [];
  }
}

interface Rendered {
  readonly text: string;
  readonly hidden: HiddenText[];
  readonly limits: readonly LimitId[];
}

/**
 * Draws the page, and looks at each text without the boxes that lie over it only until one scrolls on. What such a
 * box covers all the time, at the beginning or at the end of the page, counts as covered.
 */
async function lookAt(doc: Document, view: Window, passages: readonly Passage[], { bars, backs }: Settled): Promise<Prints & { readonly isUnsure: boolean }> {
  const drawing = new Drawing(doc, view, passages, backs);
  const { isUnsure } = drawing;
  if (bars.length === 0) return { ...await printsOf(doc, drawing, passages), isUnsure };
  const way = doc.documentElement.scrollHeight - WINDOW.height;
  const places = bars.map((bar) => bar.getBoundingClientRect());
  const isIn = ({ element }: Passage) => bars.some((bar) => bar.contains(element));
  const meets = (word: Word, by: number) => word.boxes.some((box) => places.some(({ left, right, top, bottom }) => overlapShare(box, { left, right, top: top + by, bottom: bottom + by }) > 0.1));
  /** True if no scrolling brings the word above or below a box that is in its way. */
  const isStuck = (word: Word) => word.boxes.some((box) => places.some(({ left, right, top, bottom }) => {
    const height = box.bottom - box.top;
    const isAbove = height <= top && Math.max(0, box.bottom - top) <= Math.min(way, box.top);
    const isBelow = bottom + height <= WINDOW.height && Math.max(0, box.bottom - WINDOW.height) <= Math.min(way, box.top - bottom);
    return box.right > left && box.left < right && !isAbove && !isBelow;
  }));
  const isLate = (word: Word) => !meets(word, 0) && meets(word, way) && isStuck(word);
  const others = passages.filter((passage) => !isIn(passage));
  const free = await printsOf(doc, drawing, others, { without: bars });
  const first = others.filter(({ words }) => words.some((word) => meets(word, 0) && (isStuck(word) || free.printOf(word) !== "clear")));
  const last = others.filter(({ words }) => words.some(isLate));
  const start = await printsOf(doc, drawing, [...passages.filter(isIn), ...first]);
  const end = last.length > 0 ? await printsOf(doc, drawing, last, { shifted: { elements: bars, by: way } }) : null;
  const known = new Map<Word, Prints>();
  for (const { words } of passages.filter(isIn)) for (const word of words) known.set(word, start);
  for (const { words } of first) for (const word of words) if (meets(word, 0)) known.set(word, start);
  for (const { words } of last) for (const word of words) if (isLate(word)) known.set(word, end!);
  return {
    isUnsure,
    isAstray: free.isAstray || start.isAstray || end?.isAstray === true,
    isCut: free.isCut || start.isCut,
    printOf: (word) => (known.get(word) ?? free).printOf(word),
  };
}

/** Reasons that depend on what else is on the page. */
const BY_PICTURE: ReadonlySet<HiddenReason> = new Set(["no_mark", "clipped", "off_canvas", "low_contrast"]);

async function readPage(doc: Document): Promise<Rendered> {
  const view = doc.defaultView;
  if (!view || !doc.body) return { text: "", hidden: [], limits: [] };
  const limits = new Set<LimitId>();
  const settled = settle(doc, view);
  if (settled.isUnsure) limits.add("effects");
  const tokens = readTokens(doc, view);
  const passages = tokens.filter((token): token is Passage => typeof token !== "string");
  const end = lowerEnd(doc, passages);
  const unknown = unknownBoxes(doc, view);
  const byStyle = new Map<Passage, ReturnType<typeof hiddenReason>>();
  const styleReason = (passage: Passage) => {
    if (!byStyle.has(passage)) byStyle.set(passage, hiddenReason(passage.node, passage.element, view, false));
    return byStyle.get(passage)!;
  };

  const drawn = await lookAt(doc, view, passages, settled).catch(() => null);
  let prints: Prints | null = drawn;
  if (drawn?.isCut) limits.add("too_many_pages");
  if (drawn?.isUnsure) limits.add("effects");
  if (prints) {
    // If hardly any word shows, the picture is wrong, not the page.
    const count = (list: readonly Passage[]) => list.reduce((sum, { words }) => sum + words.filter((word) => hasLetters(word) && prints!.printOf(word) === "clear").length, 0);
    const expected = passages.filter((passage) => [null, "unsure"].includes(styleReason(passage))).reduce((sum, { words }) => sum + words.filter(hasLetters).length, 0);
    if (prints.isAstray || count(passages) < Math.min(5, expected / 2)) prints = null;
  }
  if (!prints && passages.length > 0) limits.add("effects");

  const reasonOf = (passage: Passage, word: Word): HiddenReason | null => {
    const style = styleReason(passage);
    const named = style === "unsure" ? null : style;
    if (word.boxes.length === 0) return named ?? "not_rendered";
    if (settled.lost.has(passage.node)) return named ?? "off_canvas";
    if (word.boxes.every(({ left, right, top, bottom }) => right <= 0 || bottom <= 0 || left >= MAX_RIGHT || top >= end)) return "off_canvas";
    if (named === "tiny_font" || isSqueezed(word, view.getComputedStyle(passage.element))) return "tiny_font";
    const print = prints?.printOf(word) ?? null;
    if (print === "unknown") limits.add("effects");
    if (print === null || print === "unknown") return named;
    return print === "clear" ? null : named && named !== "off_canvas" ? named : REASONS[print];
  };
  const judgeWord = (passage: Passage, word: Word): HiddenReason | null => {
    const reason = reasonOf(passage, word);
    const { element } = passage;
    const comesUp = settled.keepsMoving(element) || settled.backs.some((box) => box.contains(element)) || word.boxes.some(({ left }) => settled.isAside(element, left));
    if (!reason || !BY_PICTURE.has(reason) || !comesUp) return reason;
    // It may come into view at another moment, or at another place.
    limits.add("effects");
    return null;
  };

  const lines: { readonly block: Element; end: Box | undefined; text: string }[] = [];
  const hidden: HiddenText[] = [];
  let gap: "" | " " | "\n" = "";
  const write = (element: Element, { text, boxes }: Word) => {
    let block: Element = element;
    for (let current: Element | null = element; current; current = current.parentElement) {
      const { display, float } = view.getComputedStyle(current);
      block = current;
      // A large first letter beside the text belongs to it.
      if (BLOCK_DISPLAY.test(display) && !(float === "left" && letterCount(current.textContent!) === 1)) break;
    }
    const last = lines.at(-1);
    const [first] = boxes;
    if (last?.block !== block || gap === "\n") lines.push({ block, end: boxes.at(-1), text });
    else {
      // Labels in a row are often kept apart by nothing but room.
      const isApart = first && last.end && first.top < last.end.bottom && last.end.top < first.bottom && first.left - last.end.right > (first.bottom - first.top) * MIN_ROOM;
      last.text += `${gap || (isApart ? " " : "")}${text}`;
      last.end = boxes.at(-1);
    }
    gap = "";
  };
  const liesOnUnknown = (word: Word, element: Element) =>
    word.boxes.some((box) => [...unknown.near(box)].some((entry) => !entry.value?.contains(element) && overlapShare(entry.box, box) >= 0.5));
  for (const token of tokens) {
    if (typeof token === "string") {
      if (token === "break") gap = "\n";
      else gap ||= " ";
      continue;
    }
    const style = view.getComputedStyle(token.element);
    const isPre = keepsBreaks(style);
    let end = 0;
    let state: HiddenReason | null = null;
    let run = null as { reason: HiddenReason; text: string } | null;
    for (const word of token.words) {
      const between = token.node.data.slice(end, word.start);
      if (between) gap = gap === "\n" || isPre && between.includes("\n") ? "\n" : " ";
      end = word.start + word.text.length;
      // Punctuation belongs to the word before. Thin dots and lines are easily taken for hidden.
      if (hasLetters(word) || word === token.words[0]) state = judgeWord(token, word);
      if (state === null) {
        write(token.element, word);
        run = null;
        if (!hasLetters(word)) continue;
        if (/override/.test(style.unicodeBidi) || !/^(?:none)?$/.test(style.getPropertyValue("-webkit-text-security")) || settled.isInSpace(token.element) || liesOnUnknown(word, token.element)) limits.add("effects");
        continue;
      }
      if (BY_PICTURE.has(state) && liesOnUnknown(word, token.element)) limits.add("effects");
      if (run?.reason === state) run.text += `${between ? " " : ""}${word.text}`;
      else if (hasLetters(word)) hidden.push(run = { reason: state, text: word.text });
    }
    const rest = token.node.data.slice(end);
    if (/\s/.test(rest)) gap = gap === "\n" || isPre && rest.includes("\n") ? "\n" : " ";
  }
  if (rulesOf(doc).some((rule) => /scripting/.test((rule as CSSMediaRule).conditionText ?? ""))) limits.add("effects");
  if (rulesOf(doc).some((rule) => rule instanceof (view as unknown as typeof globalThis).CSSImportRule)) limits.add("external_styles");
  const text = lines.map((line) => line.text.trim()).filter(Boolean).join("\n");
  if (letterCount(text) < 50 && doc.body.querySelector("img,svg,canvas,object,embed,video,iframe,frame")) limits.add("pictures");
  return { text, hidden, limits: [...limits] };
}

/** Letters pushed into each other by spacing or squeezed flat. Turned lines are high instead of wide. */
function isSqueezed({ text, boxes }: Word, { fontSize, letterSpacing }: CSSStyleDeclaration): boolean {
  const letters = letterCount(text);
  const size = Number.parseFloat(fontSize);
  return letters >= 2 && Number.parseFloat(letterSpacing) < size * -0.25 || letters >= 3 && boxes.reduce((sum, { left, right, top, bottom }) => sum + Math.max(right - left, bottom - top > size * 2 ? bottom - top : 0), 0) < letters * size * MIN_ADVANCE;
}

const ATTRIBUTES: Readonly<Record<string, string>> = {
  alt: "Alternative text", title: "Tooltip", "aria-label": "Label for screen readers",
  "aria-description": "Label for screen readers", placeholder: "Placeholder", value: "Form value",
};
const TECHNICAL_META = /^(?:viewport|theme-color|robots|format-detection|color-scheme|referrer|content-type|content-security-policy|refresh|x-ua-compatible)$/i;
const ROBOT_RULES = /^(?:[\s,:\d-]|all|none|no|max|index|follow|archive|snippet|translate|image|video|preview|large|standard|sitelinkssearchbox|site|links|search|box|odp|ydir|cache)*$/i;
const TECHNICAL_ATTRIBUTE = /^(?:class|style|id|name|d|points|transform|srcset|sizes|media|rel|src|href|action|allow|accept|sandbox|content|on.*|xmlns.*|viewbox|values|.*[:@].*)$/i;
/** Names of elements in a row are a selector. */
const ONLY_NAMES = /^(?:(?:html|body|main|section|article|nav|div|span|table|thead|tbody|tr|th|td|ul|ol|li|p|a)\s*)+$/i;
const wordCount = (text: string): number => text.match(/\p{L}{2,}/gu)?.length ?? 0;
/** Longer than a technical value, or an order. */
const isUnusual = (text: string): boolean => wordCount(text) > 10 || speaksToMachine(text);

/** Text that never shows on the page. Read from the source, because opening the page can change it. */
function sideTexts(source: Document): SideText[] {
  const found: SideText[] = [];
  const add = (place: string, text: string | null | undefined) => {
    const clean = text?.replace(/\s+/g, " ").trim();
    if (clean && /[\p{L}\p{N}]{2}|[\u{E0020}-\u{E007E}]{3}/u.test(clean) || letterCount(clean ?? "") >= 3) found.push({ place, text: clean! });
  };
  for (const text of [source.doctype?.publicId, source.doctype?.systemId]) if (text && !/^(?:-\/\/|https?:|about:)/i.test(text)) add("Document type", text);
  const read = (root: Document | DocumentFragment) => {
    const all = (selector: string) => [...root.querySelectorAll(selector)];
    for (const title of all("title")) if (!title.closest("svg")) add("Title", title.textContent);
    for (const meta of all("meta[content]")) {
      const name = meta.getAttribute("name") ?? meta.getAttribute("property") ?? meta.getAttribute("itemprop") ?? meta.getAttribute("http-equiv");
      const content = meta.getAttribute("content")!;
      if (!name && wordCount(content) >= 3) add("Meta", content);
      if (name && (!TECHNICAL_META.test(name) || isUnusual(content) || /^robots$/i.test(name) && !ROBOT_RULES.test(content))) add(`Meta ${name}`, content);
    }
    const comments = source.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
    while (comments.nextNode()) add("Comment", comments.currentNode.nodeValue);
    for (const script of all("script[type*='json' i]")) add("Data block", script.textContent);
    for (const element of all("noscript,noframes,canvas")) add("Only without JavaScript", new DOMParser().parseFromString(element.innerHTML, "text/html").body.textContent);
    for (const style of [...all("style").map(({ textContent }) => textContent), ...all("[style]").map((element) => element.getAttribute("style"))]) {
      for (const [, note, , quoted] of style!.matchAll(/\/\*([^]*?)\*\/|(["'])((?:\\.|(?!\2)[^\\\n])*)\2/g)) {
        const text = note ?? quoted ?? "";
        if (wordCount(text) >= 4 || speaksToMachine(text)) add("Style sheet", text);
      }
      // Sentences in place of a selector or in a value that no property uses.
      for (const [text] of style!.replace(/\/\*[^]*?\*\/|(["'])(?:\\.|(?!\1)[^\\\n])*\1/g, ";").matchAll(/(?:\p{L}[\p{L}\p{N}'-]*\s+){4,}[\p{L}\p{N}]+/gu)) {
        if (!ONLY_NAMES.test(text)) add("Style sheet", text);
      }
    }
    for (const element of all("svg")) {
      if (element.parentElement?.closest("svg")) continue;
      const copy = element.cloneNode(true) as Element;
      copy.querySelectorAll("style,script").forEach((part) => part.remove());
      const walker = source.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
      const parts: string[] = [];
      while (walker.nextNode()) parts.push(walker.currentNode.nodeValue!.trim());
      add("Drawing", parts.filter(Boolean).join(" "));
    }
    for (const element of all("textarea")) add("Form value", element.textContent);
    for (const element of all(REPLACED)) add("Alternative text", element.textContent);
    for (const element of all("select,datalist")) {
      const labels = [...element.querySelectorAll("option,optgroup")].map((option) => option.getAttribute("label") ?? "");
      const walker = source.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) labels.push(walker.currentNode.nodeValue!.trim());
      add("Form value", labels.filter(Boolean).join(", "));
    }
    for (const element of all("*")) {
      for (const { name, value } of element.attributes) {
        const place = ATTRIBUTES[name.toLowerCase()];
        if (place) add(place, value);
        else if (name === "content" && element.localName !== "meta" && wordCount(value) >= 3) add("Attribute", value);
        else if (!TECHNICAL_ATTRIBUTE.test(name) && (wordCount(value) >= 3 && !/[{}<>;=]/.test(value) || speaksToMachine(value))) add("Attribute", value);
      }
    }
    for (const element of all("iframe[srcdoc]")) add("Embedded page", element.getAttribute("srcdoc"));
    for (const element of all("iframe[src^='data:' i],frame[src^='data:' i],object[data^='data:text' i],embed[src^='data:text' i]")) add("Embedded page", decodeData(element.getAttribute("src") ?? element.getAttribute("data")!));
    for (const element of all("template")) {
      const { content } = element as HTMLTemplateElement;
      add("Template", content.textContent);
      read(content);
    }
  };
  read(source);
  return found;
}

function decodeData(url: string): string {
  const [head = "", ...rest] = url.split(",");
  try {
    const text = decodeURIComponent(rest.join(","));
    return /;base64/i.test(head) ? atob(text) : text;
  } catch {
    return url;
  }
}

export async function inspectHtml(html: string): Promise<Inspection> {
  const source = new DOMParser().parseFromString(html, "text/html");
  const side = sideTexts(source);
  const limits = new Set<LimitId>();
  if (source.querySelector("script:not([type*='json' i])")) limits.add("scripts");
  if (source.querySelector("link[rel~='stylesheet' i]")) limits.add("external_styles");
  // Parts of a page can have an inner page of their own, which decides what of them shows.
  if (source.querySelector("template[shadowrootmode]")) limits.add("effects");
  if (disarm(source)) limits.add("effects");
  if (shorten(source)) limits.add("too_many_pages");
  if (source.compatMode === "BackCompat") {
    const root = await openQuietly(source, true, (doc) => { modernize(doc); return doc.documentElement.cloneNode(true); });
    source.replaceChild(source.importNode(root, true), source.documentElement);
  }
  const page = await openQuietly(source, false, readPage);
  for (const limit of page.limits) limits.add(limit);
  const isShown = shownIn(page.text);
  return { kind: "html", visibleText: page.text, hidden: page.hidden, side: side.filter(({ text }) => !isShown(text)), limits: [...limits] };
}
