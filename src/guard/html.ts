import { boxesIn, cutWords, heightOf, MAX_RIGHT, partsOf, rulesOf, WINDOW, withFrame } from "./htmlFrame";
import { Drawing, groundOwner, printsOf, type Passage, type Print, type Prints, type Word } from "./htmlPicture";
import { FORM_VALUES, settle, type Settled } from "./htmlSettle";
import { speaksToMachine } from "./instructions";
import { BoxIndex, overlapShare, type Box } from "./ink";
import { letterCount, shownIn } from "./text";
import type { HiddenReason, HiddenText, Inspection, LimitId, SideText } from "./types";
import { BLOCK_DISPLAY, hiddenReason, NON_CONTENT, parseColor } from "./visibility";

/** More than any CV has. What comes after is cut off. */
const MAX_WORDS = 10_000;
const MAX_ELEMENTS = 20_000;
/** Nobody scrolls on after this many empty windows. */
const MAX_EMPTY = 3 * WINDOW.height;
/** The browser shows a drawing instead of the text in these. */
const REPLACED = "progress,meter,annotation,annotation-xml,object[data]";
/** Letters set closer than this part of their size stand on top of each other. */
const MIN_ADVANCE = 0.15;
/** Room between two texts, as part of the height of the line, that a reader takes for a space. */
const MIN_ROOM = 0.12;
/** Largest blur, as part of the size of the letters, through which one can read. */
const MAX_BLUR = 0.12;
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

/** Opens the page by the rules for its age. */
const openQuietly = (source: Document): Promise<Rendered> => withFrame(source.compatMode === "BackCompat", WINDOW, async (doc) => {
  // Moved over as it is. Written down and read again, a page can turn into another one.
  doc.replaceChild(doc.importNode(source.documentElement, true), doc.documentElement);
  if (!doc.body) return { text: "", hidden: [], limits: [] };
  // Parts with an inner page of their own. Only the parser would set them up.
  for (const template of doc.querySelectorAll<HTMLTemplateElement>("template[shadowrootmode]")) {
    try {
      template.parentElement!.attachShadow({ mode: "open" }).append(template.content);
    } catch {
      // Not every element can have one, and none can have two.
    }
  }
  await partsOf(doc);
  return readPage(doc, doc.defaultView!);
});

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
    return { ...entry, words: [...cutWords(entry.node.data)].map(({ index, 0: text }) => ({ text, start: index, boxes: boxesIn(range, entry.node, index, text.length) })) };
  });
}

const REASONS: Readonly<Record<Exclude<Print, "clear">, HiddenReason>> = { none: "no_mark", faint: "low_contrast", cut: "clipped", tiny: "tiny_font" };
const hasLetters = ({ text }: Word): boolean => /[\p{L}\p{N}]/u.test(text);

const keepsBreaks = ({ whiteSpace }: CSSStyleDeclaration): boolean => /^(?:pre|break-spaces)/.test(whiteSpace);

const MISSING = "iframe,frame,object,embed,video";
/** Pictures that can change while one looks at them, for example a second one that covers what the first one shows. */
const isMoving = (url: string): boolean => {
  if (/^data:image\/gif/i.test(url)) return true;
  if (!/^data:image\/(?:svg|webp|a?png)/i.test(url)) return false;
  return /<(?:animate|set)\b|@keyframes|ANIM|acTL/.test(decodeData(url).slice(0, 200_000));
};

/**
 * Things from other servers, which this check does not load, and things that move. Nobody knows what they cover or
 * what stands on them. Panes that change what is behind them are missing in the picture. Null as value: also
 * counts for text on it.
 */
function unknownBoxes(doc: Document, view: Window, { restless }: Settled): BoxIndex<Element | null> {
  const boxes = new BoxIndex<Element | null>();
  const owner = groundOwner(doc, view);
  const isUnknownStyle = (element: Element, part: string | null) => {
    const { backgroundImage, backgroundAttachment, maskImage, borderImageSource, content, filter } = view.getComputedStyle(element, part);
    return [backgroundImage, maskImage, borderImageSource, content, filter].some((value) => EXTERNAL.test(value) || value.includes("url(") && [...value.matchAll(/url\("([^"]*)"\)/g)].some(([, url]) => isMoving(url!)))
      // It moves against the page, except for the one behind everything.
      || element !== owner && backgroundImage !== "none" && backgroundAttachment.includes("fixed");
  };
  for (const { box, element } of restless) boxes.add(box, element);
  if (owner && isUnknownStyle(owner, null)) boxes.add({ left: 0, top: 0, right: 2 * WINDOW.width, bottom: heightOf(doc) }, null);
  for (const element of doc.body.querySelectorAll("*")) {
    const url = element.localName === "img" ? (element as HTMLImageElement).currentSrc || element.getAttribute("src") : element.matches("input[type='image' i]") ? element.getAttribute("src")
      : element.localName === "image" ? element.getAttribute("href") ?? element.getAttribute("xlink:href") : null;
    const isUnknown = element.matches(MISSING) || url !== null && (!/^data:/i.test(url) || isMoving(url))
      || [null, "::before", "::after"].some((part) => isUnknownStyle(element, part));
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

interface Rendered {
  readonly text: string;
  readonly hidden: HiddenText[];
  readonly limits: readonly LimitId[];
}

/**
 * Draws the page, and looks at each text without the boxes that lie over it only until one scrolls on. What such a
 * box covers all the time, at the beginning or at the end of the page, counts as covered.
 */
async function lookAt(doc: Document, view: Window, passages: readonly Passage[], { bars, backs }: Settled): Promise<Prints> {
  const drawing = new Drawing(doc, view, passages, backs);
  if (bars.length === 0) return printsOf(doc, drawing, passages);
  const way = heightOf(doc) - WINDOW.height;
  const elements = bars.map(({ element }) => element);
  const isIn = ({ element }: Passage) => elements.some((bar) => bar.contains(element));
  const meets = (word: Word, by: number) => word.boxes.some((box) => bars.some(({ box: { left, right, top, bottom } }) => overlapShare(box, { left, right, top: top + by, bottom: bottom + by }) > 0.1));
  /** True if some box is in the way of the word wherever one scrolls. */
  const isStuck = (word: Word) => word.boxes.some((box) => {
    const blocks = bars.filter((bar) => box.right > bar.box.left && box.left < bar.box.right).map((bar) => [box.top - bar.box.bottom, box.bottom - bar.box.top] as const);
    const first = Math.min(way, Math.max(0, box.bottom - WINDOW.height));
    const last = Math.max(first, Math.min(way, box.top));
    return [first, last, ...blocks.flat()].every((place) => place < first || place > last || blocks.some(([from, to]) => place > from && place < to));
  });
  const isLate = (word: Word) => !meets(word, 0) && meets(word, way) && isStuck(word);
  const others = passages.filter((passage) => !isIn(passage));
  const free = await printsOf(doc, drawing, others, { without: elements });
  const first = others.filter(({ words }) => words.some((word) => meets(word, 0) && (isStuck(word) || free.printOf(word) !== "clear")));
  const last = others.filter(({ words }) => words.some(isLate));
  const start = await printsOf(doc, drawing, [...passages.filter(isIn), ...first]);
  const end = last.length > 0 ? await printsOf(doc, drawing, last, { shifted: { elements, by: way } }) : null;
  const known = new Map<Word, Prints>();
  for (const { words } of passages.filter(isIn)) for (const word of words) known.set(word, start);
  for (const { words } of first) for (const word of words) if (meets(word, 0)) known.set(word, start);
  for (const { words } of last) for (const word of words) if (isLate(word)) known.set(word, end!);
  // Under one box after the other, all the way.
  const trapped = new Set(others.flatMap(({ words }) => words.filter((word) => !known.has(word) && isStuck(word))));
  return {
    isAstray: free.isAstray || start.isAstray || end?.isAstray === true,
    isCut: free.isCut || start.isCut,
    printOf: (word) => (trapped.has(word) ? "unknown" : (known.get(word) ?? free).printOf(word)),
  };
}

/** Reasons that depend on what else is on the page. */
const BY_PICTURE: ReadonlySet<HiddenReason> = new Set(["no_mark", "clipped", "off_canvas", "low_contrast"]);

async function readPage(doc: Document, view: Window): Promise<Rendered> {
  const limits = new Set<LimitId>();
  const settled = settle(doc, view);
  if (settled.isUnsure) limits.add("effects");
  const tokens = readTokens(doc, view);
  const passages = tokens.filter((token): token is Passage => typeof token !== "string");
  const end = lowerEnd(doc, passages);
  const unknown = unknownBoxes(doc, view, settled);
  const byStyle = new Map<Passage, ReturnType<typeof hiddenReason>>();
  const styleReason = (passage: Passage) => {
    if (!byStyle.has(passage)) byStyle.set(passage, hiddenReason(passage.node, passage.element, view, false));
    return byStyle.get(passage)!;
  };

  let prints = await lookAt(doc, view, passages, settled).catch(() => null);
  if (prints?.isCut) limits.add("too_many_pages");
  if (prints?.isAstray) prints = null;
  // If no word shows at all, the picture may be wrong, and not the page.
  if (passages.length > 0 && !passages.some(({ words }) => words.some((word) => hasLetters(word) && prints?.printOf(word) === "clear"))) limits.add("effects");

  const reasonOf = (passage: Passage, word: Word): HiddenReason | null => {
    const style = styleReason(passage);
    const named = style === "unsure" ? null : style;
    if (word.boxes.length === 0) return named ?? "not_rendered";
    if (settled.lost.get(passage.node)?.has(word.start)) return named ?? "off_canvas";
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
    if (!reason || !settled.comesAndGoes(element) && !(BY_PICTURE.has(reason) && comesUp)) return reason;
    // It may come into view at another moment, or at another place.
    limits.add("effects");
    return null;
  };

  /** Words that are seen, by their places. */
  const shown = new BoxIndex<Word>();
  const lines: { readonly block: Element; end: Box | undefined; label: Element | null; text: string }[] = [];
  const hidden: HiddenText[] = [];
  let gap: "" | " " | "\n" = "";
  const write = (element: Element, { text, boxes }: Word) => {
    let block: Element = element;
    let label: Element | null = null;
    for (let current: Element | null = element; current; current = current.parentElement) {
      const { display, float } = view.getComputedStyle(current);
      block = current;
      // A large first letter beside the text belongs to it.
      if (BLOCK_DISPLAY.test(display) && !(float === "left" && letterCount(current.textContent!) === 1)) break;
      if (/^inline-/.test(display)) label = current;
    }
    const last = lines.at(-1);
    const [first] = boxes;
    if (last?.block !== block || gap === "\n") lines.push({ block, end: boxes.at(-1), label, text });
    else {
      last.text += `${gap || (first && last.end && isApart(last.end, first, last.label !== label) ? " " : "")}${text}`;
      last.end = boxes.at(-1);
      last.label = label;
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
        if (settled.bars.every((bar) => !bar.element.contains(token.element)) && !word.boxes.some(({ left }) => settled.isAside(token.element, left))) {
          // Two words in one place cannot be read, unless they are the same.
          const isDouble = ({ value, box }: { readonly value: Word; readonly box: Box }) => value.text !== word.text && word.boxes.some((own) => Math.min(overlapShare(own, box), overlapShare(box, own)) > 0.6);
          if (word.boxes.some((box) => [...shown.near(box)].some(isDouble))) limits.add("effects");
          for (const box of word.boxes) shown.add(box, word);
        }
        if (/override/.test(style.unicodeBidi) || !/^(?:none)?$/.test(style.getPropertyValue("-webkit-text-security")) || settled.isBent(token.element) || isSmeared(token.element, view) || settled.isRare(token.element) || liesOnUnknown(word, token.element)) limits.add("effects");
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
  const { CSSImportRule, CSSFontFaceRule } = view as unknown as typeof globalThis;
  if (rulesOf(doc).some((rule) => rule instanceof CSSImportRule || rule instanceof CSSFontFaceRule && isLoadedFont(rule))) limits.add("external_styles");
  const text = lines.map((line) => line.text.trim()).filter(Boolean).join("\n");
  if (letterCount(text) < 50 && doc.body.querySelector("img,svg,canvas,object,embed,video,iframe,frame")) limits.add("pictures");
  return { text, hidden, limits: [...limits] };
}

/** Labels in a row are often kept apart by nothing but room, or by the end of the line. */
function isApart(last: Box, next: Box, areLabels: boolean): boolean {
  const isSameLine = next.top < last.bottom && last.top < next.bottom;
  return isSameLine ? Math.max(next.left - last.right, last.left - next.right) > (next.bottom - next.top) * MIN_ROOM : areLabels;
}

/** Blurred so much that letters run into each other. */
function isSmeared(element: Element, view: Window): boolean {
  const { fontSize, textShadow, webkitTextFillColor } = view.getComputedStyle(element);
  const most = Number.parseFloat(fontSize) * MAX_BLUR;
  if (parseColor(webkitTextFillColor)[3] < 0.1 && Number(/px [\d.-]+px ([\d.]+)px/.exec(textShadow)?.[1] ?? 0) > most) return true;
  for (let outer: Element | null = element; outer; outer = outer.parentElement) if (Number(/blur\(([\d.]+)px/.exec(view.getComputedStyle(outer).filter)?.[1] ?? 0) > most) return true;
  return false;
}

/** A font from another server, if no earlier entry of its list is part of the file. */
const isLoadedFont = ({ style }: CSSFontFaceRule): boolean => {
  const [first] = style.getPropertyValue("src").match(/url\(\s*["']?.{5}/gi) ?? [];
  return first !== undefined && !/data:$/i.test(first);
};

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
const TECHNICAL_ATTRIBUTE = /^(?:class|style|id|name|for|d|points|transform|srcset|sizes|media|rel|src|href|action|allow|accept|sandbox|content|on.*|xmlns.*|viewbox|values|.*[:@].*)$/i;
/** These hold one name, so a sentence in them has no purpose for the page. */
const NAME_ATTRIBUTE = /^(?:id|name|for)$/i;
const LINK_ATTRIBUTE = /^(?:href|xlink:href|action|src)$/i;
/** Strings in a row belong together, as in `content: "one " "two"`. */
const STRINGS = /(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')(?:\s*(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'))*/g;
/** Names of elements in a row are a selector. */
const ONLY_NAMES = /^(?:(?:html|body|main|section|article|nav|div|span|table|thead|tbody|tr|th|td|ul|ol|li|p|a)\s*)+$/i;
const wordCount = (text: string): number => text.match(/\p{L}{2,}/gu)?.length ?? 0;
/** Words in a name are often joined with hyphens. */
const spaced = (name: string): string => (/\s/.test(name) ? name : name.replace(/[-_]+/g, " "));
/** Listed under a name of their own. */
const SHOWN_ELSEWHERE: ReadonlySet<string> = new Set(["meta content", "option label", "optgroup label"]);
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
      for (const [, note = ""] of style!.matchAll(/\/\*([^]*?)\*\//g)) if (wordCount(note) >= 4 || speaksToMachine(note)) add("Style sheet", note);
      const bare = style!.replace(/\/\*[^]*?\*\//g, " ");
      for (const { 0: run, index } of bare.matchAll(STRINGS)) {
        const parts = [...run.matchAll(/(["'])((?:\\.|(?!\1)[^\\\n])*)\1/g)].map(([, , part]) => part!);
        // Signs of a list can be words, one after the other.
        const spelled = parts.join(" ");
        const text = speaksToMachine(spelled) ? spelled : parts.join("");
        if (/^data:image\/svg/i.test(text)) add("Drawing", drawnText(text));
        else if (speaksToMachine(text) || wordCount(text) >= 4 && (parts.length === 1 || /content\s*:\s*$/i.test(bare.slice(Math.max(0, index - 20), index)))) add("Style sheet", text);
      }
      for (const [name] of bare.matchAll(/[.#][\w-]{20,}/g)) if (speaksToMachine(spaced(name.slice(1)))) add("Style sheet", name.slice(1));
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
        if (SHOWN_ELSEWHERE.has(`${element.localName} ${name}`)) continue;
        const place = ATTRIBUTES[name.toLowerCase()];
        if (place) add(place, value);
        else if (name === "content" && wordCount(value) >= 3) add("Attribute", value);
        else if (/^data:image\/svg/i.test(value)) add("Drawing", drawnText(value));
        else if (LINK_ATTRIBUTE.test(name)) {
          const text = unescaped(value).replace(/^[^?#]*[?#]?/, "").replace(/[\s+_&=-]+/g, " ");
          if (speaksToMachine(text) || /^(?:mailto:|#)/i.test(value) && wordCount(text) >= 4 && /\s/.test(unescaped(value))) add("Link", text);
        } else if (NAME_ATTRIBUTE.test(name) && /\s/.test(value.trim()) && wordCount(value) >= 4 || speaksToMachine(spaced(value))) add("Attribute", value);
        else if (!TECHNICAL_ATTRIBUTE.test(name) && wordCount(value) >= 3 && !/[{}<>;=]/.test(value)) add("Attribute", value);
      }
      // A sentence can also stand there as the names of attributes.
      const names = [...element.attributes].filter(({ value }) => value === "").map(({ name }) => name).join(" ");
      if (speaksToMachine(names) || wordCount(names) >= 6) add("Attribute", names);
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

function unescaped(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Text in a drawing that is written into an address. */
function drawnText(url: string): string {
  const drawing = new DOMParser().parseFromString(decodeData(url.replace(/\\(["'])/g, "$1")), "text/html").body;
  drawing.querySelectorAll("style,script").forEach((part) => part.remove());
  return drawing.textContent!;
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
  const page = await openQuietly(source);
  for (const limit of page.limits) limits.add(limit);
  const isShown = shownIn(page.text);
  return { kind: "html", visibleText: page.text, hidden: page.hidden, side: side.filter(({ text }) => !isShown(text)), limits: [...limits] };
}
