import { markText, MAX_RIGHT, printsOf, WINDOW, type Passage, type Print, type Prints, type Word } from "./htmlPicture";
import { speaksToMachine } from "./instructions";
import { BoxIndex, overlapShare, type Box } from "./ink";
import { letterCount, shownIn } from "./text";
import type { HiddenReason, HiddenText, Inspection, LimitId, SideText } from "./types";
import { BLOCK_DISPLAY, hiddenReason, NON_CONTENT, parseColor } from "./visibility";

/** Nothing is loaded from other servers and no script runs, so a checked page cannot do or report anything. */
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
/** More than any CV has. What comes after is cut off. */
const MAX_WORDS = 10_000;
const MAX_ELEMENTS = 20_000;
/** Nobody scrolls on after this many empty windows. */
const MAX_EMPTY = 3 * WINDOW.height;
/** Letters set closer than this part of their size stand on top of each other. */
const MIN_ADVANCE = 0.15;
const FORM_VALUES = "textarea,select,datalist";
const EXTERNAL = /url\(["']?(?!data:|#)/i;

/** A form lets its fields, and a document its forms and pictures, replace functions of the same name. */
const isClobbering = (name: string): boolean => name in HTMLFormElement.prototype || name in Document.prototype;

/**
 * Takes out what could reach other servers in spite of the policy (some links do), what shows only without
 * scripts, and names that could mislead this check. Returns true if the page may look different after that.
 */
function disarm(source: Document): boolean {
  source.querySelectorAll("script,link,base,meta[http-equiv]").forEach((element) => element.remove());
  source.querySelectorAll("noscript,noframes,canvas").forEach((element) => element.replaceChildren());
  source.querySelectorAll("iframe,frame").forEach((element) => { for (const name of ["src", "srcdoc"]) element.removeAttribute(name); });
  const comments = source.createTreeWalker(source, NodeFilter.SHOW_COMMENT);
  const notes: Node[] = [];
  while (comments.nextNode()) notes.push(comments.currentNode);
  for (const note of notes) note.parentNode!.removeChild(note);

  const styles = [...source.querySelectorAll("style")].map(({ textContent }) => textContent).join("\n");
  let isUnsure = false;
  for (const element of source.querySelectorAll("*")) {
    for (const { name, value, namespaceURI } of [...element.attributes]) {
      // Names that only HTML allows would spoil the picture.
      if (!namespaceURI && !/^[A-Za-z_][\w.-]*$/.test(name)) element.removeAttribute(name);
      if (!/^(?:id|name)$/.test(name) || !isClobbering(value) || !/^(?:form|img|iframe|embed|object|input|button|select|textarea|fieldset|output)$/.test(element.localName)) continue;
      element.setAttribute(name, `field-${value}`);
      isUnsure ||= styles.includes(value);
    }
    const isMoving = element.localName === "marquee";
    isUnsure ||= isMoving;
    if (isMoving || /[^\w.-]/.test(element.localName)) {
      // Moving text would stand somewhere else in each drawing. Names such as `<o:p>` come from Word.
      const plain = source.createElement(isMoving ? "div" : element.localName.replace(/[^\w.-]/g, "-"));
      for (const { name, value } of element.attributes) plain.setAttribute(name, value);
      plain.append(...element.childNodes);
      element.replaceWith(plain);
    }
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

const isNoticeable = ({ clientHeight, clientWidth }: Element): boolean => clientHeight >= 40 && clientWidth >= 100;

/** Shows the page as it looks after all animations, and with the whole content of boxes one can scroll. */
function settle(doc: Document, view: Window): { readonly wide: ReadonlySet<Element>; readonly isPlain: (element: Element) => boolean } {
  const calm = doc.createElement("style");
  // The odd selector is stronger than any rule of the page.
  calm.textContent = ["", "::before", "::after"].map((part) => `*:not(#a#a#a#a#a)${part}`).join(",")
    + "{animation-delay:-60s!important;animation-play-state:paused!important;transition:none!important}";
  doc.documentElement.append(calm);
  const restless = new Set<Element>();
  let isTurned = false;
  const wide = new Set<Element>();
  for (const element of doc.body.querySelectorAll<HTMLElement>("*")) {
    const style = view.getComputedStyle(element);
    if (style.animationName !== "none" && /infinite/.test(style.animationIterationCount) || style.backfaceVisibility === "hidden") restless.add(element);
    isTurned ||= /matrix3d/.test(style.transform) || /[xy]|\d \d/.test(style.rotate);
    if (style.contentVisibility === "auto") element.style.setProperty("content-visibility", "visible", "important");
    const isTall = /auto|scroll/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1;
    const isWide = /auto|scroll/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
    if (!isTall && !isWide || !isNoticeable(element) || element.matches(FORM_VALUES)) continue;
    // A box around it that cuts off its content would now cut off the lines one could scroll to.
    const frames: HTMLElement[] = [];
    for (let outer = element.parentElement; outer; outer = outer.parentElement) if (/hidden|clip/.test(view.getComputedStyle(outer).overflow)) frames.push(outer);
    const box = element.getBoundingClientRect();
    if (!frames.every((outer) => isNoticeable(outer) && overlapShare(box, outer === doc.body || outer === doc.documentElement ? { left: 0, top: 0, right: WINDOW.width, bottom: WINDOW.height } : outer.getBoundingClientRect()) >= 0.5)) continue;
    if (isWide) wide.add(element);
    for (const outer of frames) outer.style.setProperty("overflow", "visible", "important");
    for (const [name, value] of [["overflow", "visible"], ["max-height", "none"], ...(isTall ? [["height", "auto"]] : [])]) element.style.setProperty(name!, value!, "important");
  }
  // The back of a turned card shows in the picture, even if it is set not to.
  const odd = [...restless].filter((element) => isTurned || view.getComputedStyle(element).backfaceVisibility !== "hidden");
  return { wide, isPlain: (element) => !odd.some((box) => box.contains(element)) };
}

type Token = "space" | "break" | Passage;

/** Texts of the page in the order of the file, cut into words. */
function readTokens(doc: Document): Token[] {
  const marker = `x-${Math.random().toString(36).slice(2)}`;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const found: ("space" | "break" | { readonly node: Text; readonly element: Element })[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node instanceof doc.defaultView!.Element) {
      if (node.localName === "br" && node.getClientRects().length > 0) found.push("break");
      continue;
    }
    const element = node.parentElement;
    if (!element || element.closest(`${NON_CONTENT},${FORM_VALUES},rp`)) continue;
    found.push((node as Text).data.trim() ? { node: node as Text, element } : "space");
  }
  const range = doc.createRange();
  const passages = found.map((entry) => (typeof entry === "string" ? entry : { ...entry, marker: markText(entry.node, marker) }));
  return passages.map((entry): Token => {
    if (typeof entry === "string") return entry;
    const words: Word[] = [];
    // Long runs without a space, as in Japanese, are cut as well.
    for (const { index, 0: text } of entry.node.data.matchAll(/\S{1,24}/gu)) {
      range.setStart(entry.node, index);
      range.setEnd(entry.node, index + text.length);
      const boxes = [...range.getClientRects()].filter(({ width, height }) => width > 0 && height > 0).map(({ left, top, right, bottom }) => ({ left, top, right, bottom }));
      words.push({ text, boxes, start: index });
    }
    return { marker: entry.marker, element: entry.element, node: entry.node, words };
  });
}

const REASONS: Readonly<Record<Exclude<Print, "clear">, HiddenReason>> = { none: "no_mark", faint: "low_contrast", cut: "clipped" };
const hasLetters = ({ text }: Word): boolean => /[\p{L}\p{N}]/u.test(text);

/** Colour of the empty page. */
function groundOf(doc: Document, view: Window): { readonly color: string; readonly isDark: boolean } {
  const probe = doc.createElement("div");
  probe.style.cssText = "background-color:Canvas!important;display:none!important";
  doc.documentElement.append(probe);
  const canvas = parseColor(view.getComputedStyle(probe).backgroundColor);
  probe.remove();
  const styles = [doc.documentElement, doc.body].map((element) => view.getComputedStyle(element));
  const own = styles.find(({ backgroundColor, backgroundImage }) => parseColor(backgroundColor)[3] > 0 || backgroundImage !== "none");
  const top = own ? parseColor(own.backgroundColor) : canvas;
  const mix = (index: 0 | 1 | 2) => Math.round(top[index] * top[3] + canvas[index] * (1 - top[3]));
  return { color: `rgb(${mix(0)},${mix(1)},${mix(2)})`, isDark: canvas[0] + canvas[1] + canvas[2] < 384 };
}

/**
 * Things from other servers, which this check does not load. Nobody knows what they cover or what stands on them.
 * Panes that change what is behind them are missing in the picture. Null as value: also counts for text on it.
 */
function unknownBoxes(doc: Document, view: Window): BoxIndex<Element | null> {
  const boxes = new BoxIndex<Element | null>();
  for (const element of doc.body.querySelectorAll("*")) {
    const isUnknown = element.matches("iframe,frame,object,embed,video,img:not([src^='data:' i]),image:not([href^='data:' i])")
      || [null, "::before", "::after"].some((part) => {
        const style = view.getComputedStyle(element, part);
        return EXTERNAL.test(`${style.backgroundImage} ${style.maskImage} ${style.borderImageSource} ${style.content} ${style.filter}`);
      });
    const isPane = !/^(?:none)?$/.test(view.getComputedStyle(element).backdropFilter);
    if (!isUnknown && !isPane) continue;
    for (const { left, top, right, bottom, width, height } of element.getClientRects()) {
      // A picture has no size until it is loaded. Laid over the page, it could cover anything.
      const isOpen = isUnknown && Math.min(width, height) < 24 && /absolute|fixed/.test(view.getComputedStyle(element).position);
      boxes.add(isOpen ? { left, top, right: left + WINDOW.width, bottom: top + WINDOW.height } : { left, top, right, bottom }, isUnknown ? null : element);
    }
  }
  return boxes;
}

/** Where the readable part of the page ends for a text at this place. */
function lowerEnd(doc: Document, view: Window, passages: readonly Passage[]): (element: Element) => number {
  const [root, body] = [doc.documentElement, doc.body].map((element) => view.getComputedStyle(element).overflowY);
  // The window takes over the setting of the page.
  const isFixed = /hidden|clip/.test(root === "visible" ? body! : root!);
  const tops = [...passages.flatMap(({ words }) => words.flatMap(({ boxes }) => boxes)), ...[...doc.body.querySelectorAll("img,svg,video,canvas")].map((element) => element.getBoundingClientRect())]
    .map(({ top, bottom }) => ({ top, bottom })).sort((a, b) => a.top - b.top);
  let end: number = WINDOW.height;
  for (const { top, bottom } of tops) {
    if (top > end + MAX_EMPTY) break;
    end = Math.max(end, bottom);
  }
  const pinned = new Set([...doc.body.querySelectorAll("*")].filter((element) => view.getComputedStyle(element).position === "fixed"));
  return (element) => {
    if (isFixed) return WINDOW.height;
    for (let current: Element | null = pinned.size > 0 ? element : null; current; current = current.parentElement) if (pinned.has(current)) return WINDOW.height;
    return end;
  };
}

/**
 * Files without a doctype follow older rules: colours need no `#`, lengths no unit, and class names match in
 * capitals and small letters. Writes the page down in a way that means the same by the newer rules.
 */
function modernize(doc: Document): void {
  for (const element of doc.querySelectorAll<HTMLElement>("[style]")) element.setAttribute("style", element.style.cssText);
  for (const element of doc.querySelectorAll("[class],[id]")) for (const name of ["class", "id"]) if (element.hasAttribute(name)) element.setAttribute(name, element.getAttribute(name)!.toLowerCase());
  for (const rule of rulesOf(doc)) if ("selectorText" in rule) rule.selectorText = String(rule.selectorText).toLowerCase();
  for (const style of doc.querySelectorAll("style")) if (style.sheet) style.textContent = [...style.sheet.cssRules].map(({ cssText }) => cssText).join("\n");
}

interface Rendered {
  readonly text: string;
  readonly hidden: HiddenText[];
  readonly limits: readonly LimitId[];
}

async function readPage(doc: Document): Promise<Rendered> {
  const view = doc.defaultView;
  if (!view || !doc.body) return { text: "", hidden: [], limits: [] };
  const limits = new Set<LimitId>();
  const { wide, isPlain } = settle(doc, view);
  const tokens = readTokens(doc);
  const passages = tokens.filter((token): token is Passage => typeof token !== "string");
  const ground = groundOf(doc, view);
  const endOf = lowerEnd(doc, view, passages);
  const unknown = unknownBoxes(doc, view);
  const byStyle = new Map<Passage, ReturnType<typeof hiddenReason>>();
  const styleReason = (passage: Passage) => {
    if (!byStyle.has(passage)) byStyle.set(passage, hiddenReason(passage.node, passage.element, view, false));
    return byStyle.get(passage)!;
  };

  let prints: Prints | null = await printsOf(doc, passages, ground.color, ground.isDark).catch(() => null);
  if (prints?.isCut) limits.add("too_many_pages");
  if (prints) {
    // If hardly any word shows, the picture is wrong, not the page.
    const count = (list: readonly Passage[]) => list.reduce((sum, { words }) => sum + words.filter((word) => hasLetters(word) && prints!.printOf(word) === "clear").length, 0);
    const expected = passages.filter((passage) => [null, "unsure"].includes(styleReason(passage))).reduce((sum, { words }) => sum + words.filter(hasLetters).length, 0);
    if (prints.isAstray || count(passages) < Math.min(5, expected / 2)) prints = null;
  }
  if (!prints && passages.length > 0) limits.add("effects");

  const judgeWord = (passage: Passage, word: Word): HiddenReason | null => {
    const style = styleReason(passage);
    const named = style === "unsure" ? null : style;
    if (word.boxes.length === 0) return named ?? "not_rendered";
    const end = endOf(passage.element);
    if (word.boxes.every(({ left, right, top, bottom }) => right <= 0 || bottom <= 0 || left >= MAX_RIGHT || top >= end)) {
      if (!word.boxes.some(({ left, top }) => left >= MAX_RIGHT && top < end) || ![...wide].some((box) => box.contains(passage.element))) return "off_canvas";
      limits.add("effects");
      return named === "off_canvas" ? null : named;
    }
    if (named === "tiny_font" || isSqueezed(word, view.getComputedStyle(passage.element))) return "tiny_font";
    const print = prints?.printOf(word) ?? null;
    if (print === null) return named;
    return print === "clear" ? null : named && named !== "off_canvas" ? named : REASONS[print];
  };

  const lines: { readonly block: Element; atom: Element | null; text: string }[] = [];
  const hidden: HiddenText[] = [];
  let gap: "" | " " | "\n" = "";
  const write = (element: Element, text: string) => {
    let atom: Element | null = null;
    let block: Element = element;
    for (let current: Element | null = element; current; current = current.parentElement) {
      const { display } = view.getComputedStyle(current);
      block = current;
      if (BLOCK_DISPLAY.test(display)) break;
      if (/^inline-/.test(display)) atom ??= current;
    }
    const last = lines.at(-1);
    if (last?.block !== block || gap === "\n") lines.push({ block, atom, text });
    else {
      last.text += `${gap || last.atom !== atom ? " " : ""}${text}`;
      last.atom = atom;
    }
    gap = "";
  };
  for (const token of tokens) {
    if (typeof token === "string") {
      if (token === "break") gap = "\n";
      else gap ||= " ";
      continue;
    }
    const style = view.getComputedStyle(token.element);
    const keepsBreaks = /^(?:pre|break-spaces)/.test(style.whiteSpace);
    let end = 0;
    let state: HiddenReason | null = null;
    let run = null as { reason: HiddenReason; text: string } | null;
    for (const word of token.words) {
      const between = token.node.data.slice(end, word.start);
      if (between) gap = gap === "\n" || keepsBreaks && between.includes("\n") ? "\n" : " ";
      end = word.start + word.text.length;
      // Punctuation belongs to the word before. Thin dots and lines are easily taken for hidden.
      if (hasLetters(word) || word === token.words[0]) state = judgeWord(token, word);
      if (state === null) {
        write(token.element, word.text);
        run = null;
        if (!hasLetters(word)) continue;
        if (/override/.test(style.unicodeBidi) || !/^(?:none)?$/.test(style.getPropertyValue("-webkit-text-security")) || !isPlain(token.element)
          || word.boxes.some((box) => [...unknown.near(box)].some((entry) => !entry.value?.contains(token.element) && overlapShare(entry.box, box) >= 0.5))) limits.add("effects");
        continue;
      }
      if (run?.reason === state) run.text += `${between ? " " : ""}${word.text}`;
      else if (hasLetters(word)) hidden.push(run = { reason: state, text: word.text });
    }
    if (/\s$/.test(token.node.data)) gap ||= " ";
  }
  if (rulesOf(doc).some((rule) => /scripting/.test((rule as CSSMediaRule).conditionText ?? ""))) limits.add("effects");
  if (rulesOf(doc).some((rule) => rule instanceof (view as unknown as typeof globalThis).CSSImportRule)) limits.add("external_styles");
  const text = lines.map((line) => line.text.trim()).filter(Boolean).join("\n");
  if (letterCount(text) < 50 && doc.body.querySelector("img,svg,canvas,object,embed,video,iframe")) limits.add("pictures");
  return { text, hidden, limits: [...limits] };
}

/** Letters pushed into each other by spacing or squeezed flat. Turned lines are high instead of wide. */
function isSqueezed({ text, boxes }: Word, { fontSize, letterSpacing }: CSSStyleDeclaration): boolean {
  const letters = letterCount(text);
  const size = Number.parseFloat(fontSize);
  return letters >= 2 && Number.parseFloat(letterSpacing) < size * -0.25 || letters >= 3 && boxes.reduce((sum, { left, right, top, bottom }) => sum + Math.max(right - left, bottom - top > size * 2 ? bottom - top : 0), 0) < letters * size * MIN_ADVANCE;
}

function rulesOf(doc: Document): CSSRule[] {
  const inner = (rules: CSSRuleList): CSSRule[] => [...rules].flatMap((rule) => [rule, ...("cssRules" in rule ? inner(rule.cssRules as CSSRuleList) : [])]);
  return [...doc.styleSheets].flatMap((sheet) => inner(sheet.cssRules));
}

const ATTRIBUTES: Readonly<Record<string, string>> = {
  alt: "Alternative text", title: "Tooltip", "aria-label": "Label for screen readers",
  "aria-description": "Label for screen readers", placeholder: "Placeholder", value: "Form value",
};
const TECHNICAL_META = /^(?:viewport|theme-color|robots|format-detection|color-scheme|referrer|content-type|content-security-policy|refresh|x-ua-compatible)$/i;
const ROBOT_RULES = /^(?:[\s,:\d-]|all|none|no|max|index|follow|archive|snippet|translate|image|video|preview|large|standard|sitelinkssearchbox|site|links|search|box|odp|ydir|cache)*$/i;
const TECHNICAL_ATTRIBUTE = /^(?:class|style|id|name|d|points|transform|srcset|sizes|media|rel|src|href|action|allow|accept|sandbox|content|on.*|xmlns.*|viewbox|values|.*[:@].*)$/i;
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
  const read = (root: Document | DocumentFragment) => {
    const all = (selector: string) => [...root.querySelectorAll(selector)];
    for (const title of all("title")) if (!title.closest("svg")) add("Title", title.textContent);
    for (const meta of all("meta[content]")) {
      const name = meta.getAttribute("name") ?? meta.getAttribute("property") ?? meta.getAttribute("itemprop") ?? meta.getAttribute("http-equiv");
      const content = meta.getAttribute("content")!;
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
    for (const element of all("select,datalist")) add("Form value", [...element.querySelectorAll("option")].map((option) => option.getAttribute("label") ?? option.textContent).join(", "));
    for (const element of all("*")) {
      for (const { name, value } of element.attributes) {
        const place = ATTRIBUTES[name.toLowerCase()];
        if (place) add(place, value);
        else if (!TECHNICAL_ATTRIBUTE.test(name) && (wordCount(value) >= 3 && !/[{}<>;=]/.test(value) || speaksToMachine(value))) add("Attribute", value);
      }
    }
    for (const element of all("iframe[srcdoc]")) add("Embedded page", element.getAttribute("srcdoc"));
    for (const element of all("iframe[src^='data:' i],object[data^='data:text' i],embed[src^='data:text' i]")) add("Embedded page", decodeData(element.getAttribute("src") ?? element.getAttribute("data")!));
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
