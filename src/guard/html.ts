import { Behind } from "./htmlBehind";
import { boxesIn, cutWords, heightOf, partsOf, WINDOW, withFrame } from "./htmlFrame";
import { isMoving } from "./htmlMedia";
import { atMiddle, colorsIn, layersOf, partBox, PARTS, px } from "./htmlPage";
import { Drawing, groundOwner, printsOf, type Passage, type Print, type Prints, type Word } from "./htmlPicture";
import { hasWildParts, rulesOf, selectorsOf, showVisited, watch } from "./htmlSelectors";
import { FORM_VALUES, isTrapped, settle, wayOf, type Settled } from "./htmlSettle";
import { NOT_DRAWN, REPLACED, sideTexts } from "./htmlSide";
import { disarm, readSource, shorten } from "./htmlSource";
import type { Restless } from "./htmlMotion";
import { drawnSize } from "./htmlSpace";
import { BoxIndex, coveredShare, overlapShare, type Box } from "./ink";
import { letterCount, shownIn } from "./text";
import type { HiddenReason, HiddenText, Inspection, LimitId, SideText } from "./types";
import { BLOCK_DISPLAY, hiddenReason, NON_CONTENT, parseColor } from "./visibility";

/** Nobody scrolls on after this many empty windows. */
const MAX_EMPTY = 3 * WINDOW.height;
/** Letters smaller than this are too small to read, in pixels. */
const MIN_SIZE = 6;
/** Letters set closer than this part of their size stand on top of each other. */
const MIN_ADVANCE = 0.15;
/** Room between two texts, as part of the height of the line, that a reader takes for a space. */
const MIN_ROOM = 0.12;
/** Largest blur, as part of the size of the letters, through which one can read. */
const MAX_BLUR = 0.12;
/** Nobody misses a text that something covers for a smaller part of the time than this. */
const MAX_ABSENCE = 0.3;
/** Something over this part of a word covers it. Smaller things count for less. */
const COVER = 0.5;
/** If this part of the words lies far to the right, the page is made to be scrolled sideways. */
const SIDEWAYS = 0.25;
const EXTERNAL = /url\((?!["']?(?:data:|#))|image-set\(\s*["'](?!data:)/i;

/** Opens the page by the rules for its age. */
/** `sheets` says for which screens the page asks for rules from other servers. */
const openQuietly = (source: Document, sheets: readonly string[]): Promise<Rendered> => withFrame(source.compatMode === "BackCompat", WINDOW, async (doc) => {
  // Moved over as it is. Written down and read again, a page can turn into another one.
  doc.replaceChild(doc.importNode(source.documentElement, true), doc.documentElement);
  if (!doc.body) return { text: "", hidden: [], generated: [], limits: [] };
  // Parts with an inner page of their own. Only the parser would set them up.
  for (const template of doc.querySelectorAll<HTMLTemplateElement>("template[shadowrootmode]")) {
    try {
      // In a drawing, it is no real one.
      if ("content" in template) template.parentElement!.attachShadow({ mode: "open" }).append(template.content);
    } catch {
      // Not every element can have one, and none can have two.
    }
  }
  await partsOf(doc);
  // What follows the scrolling has no place before the first pictures. In a tab in the background there are none.
  for (let turn = 0; turn < 4 && doc.getAnimations().some(({ currentTime }) => currentTime === null); turn += 1) {
    await Promise.race([new Promise(requestAnimationFrame), new Promise((resolve) => setTimeout(resolve, 100))]);
  }
  const page = await readPage(doc, doc.defaultView!);
  return sheets.some((media) => doc.defaultView!.matchMedia(media).matches) ? { ...page, limits: [...page.limits, "external_styles"] } : page;
});

type Token = "space" | "break" | Passage;

const NOT_READ = `${NON_CONTENT.replace(/,?\bsvg\b/, "")},${FORM_VALUES},${REPLACED}`;
const keepsBreaks = ({ whiteSpace }: CSSStyleDeclaration): boolean => /^(?:pre|break-spaces)/.test(whiteSpace);

/** Texts of the page in the order of the file, cut into words. Texts that only a rule adds are listed apart. */
function readTokens(doc: Document, view: Window): { readonly tokens: Token[]; readonly generated: ReadonlySet<string> } {
  const tokens: Token[] = [];
  const generated = new Set<string>();
  const range = doc.createRange();
  /** A rule can put a word or the end of a line before or after the content. */
  const readPart = (element: Element, part: string) => {
    const style = view.getComputedStyle(element, part);
    // The sign of an entry can also be a text of its own.
    const content = part === "::marker" && style.content === "normal" ? view.getComputedStyle(element).listStyleType : style.content;
    if (!content.includes('"')) return;
    // The address of a picture is no text.
    const text = [...content.replace(/\b(?:url|type)\("(?:\\.|[^"\\])*"\)/g, "").matchAll(/"((?:\\.|[^"\\])*)"/g)].map(([, piece]) => piece!.replace(/\\a\s?/gi, "\n").replace(/\\(.)/g, "$1")).join("");
    if (letterCount(text) > 1) generated.add(text.replace(/^\P{L}+/u, "").trim());
    if (text.includes("\n") && keepsBreaks(style)) tokens.push("break");
  };
  const readText = (node: Text, element: Element) => {
    const { data } = node;
    if (data.trim()) tokens.push({ node, element, words: [...cutWords(data)].map(({ index, 0: text }) => ({ text, start: index, boxes: boxesIn(range, node, index, text.length) })) });
    else tokens.push(data.includes("\n") && keepsBreaks(view.getComputedStyle(element)) ? "break" : "space");
  };
  const read = (element: Element) => {
    if (element.localName === "svg") {
      for (const text of element.querySelectorAll("text")) {
        if (text.closest(NOT_DRAWN)) continue;
        tokens.push("break");
        const walker = doc.createTreeWalker(text, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) if (!walker.currentNode.parentElement!.closest(NOT_DRAWN)) readText(walker.currentNode as Text, walker.currentNode.parentElement!);
        tokens.push("break");
      }
    }
    const isBreak = element.localName === "br" || !/\S/.test(element.textContent!) && keepsApart(element, view);
    if (isBreak && element.getClientRects().length > 0) tokens.push("break");
    if (element.localName === "svg" || element.matches(NOT_READ)) return;
    if (view.getComputedStyle(element).display.includes("list-item")) readPart(element, "::marker");
    readPart(element, "::before");
    for (const node of element.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) readText(node as Text, element);
      else if (node.nodeType === Node.ELEMENT_NODE) read(node as Element);
    }
    readPart(element, "::after");
  };
  read(doc.body);
  return { tokens, generated };
}

/** A block without a text of its own, such as a bar, stands between two lines. */
function keepsApart(element: Element, view: Window): boolean {
  const { display, float, position } = view.getComputedStyle(element);
  return BLOCK_DISPLAY.test(display) && float === "none" && !/absolute|fixed/.test(position) && !/flex|grid/.test(view.getComputedStyle(element.parentElement!).display);
}

const REASONS: Readonly<Record<Exclude<Print, "clear">, HiddenReason>> = { none: "no_mark", faint: "low_contrast", cut: "clipped", tiny: "tiny_font" };
/** Letters in circles or brackets and those of Braille count, too. */
const hasLetters = ({ text }: Word): boolean => /[\p{L}\p{N}\p{Alphabetic}\u249c-\u24b5\u2801-\u28ff\u{1f110}-\u{1f1ff}]/u.test(text);

const MISSING = "iframe,frame,object,embed,video,audio[controls]";
/** Below this, in pixels, the lines of a pattern look different on each screen. */
const FINE = 2;
/** Room for the sign before an entry of a list, in pixels. */
const SIGN_ROOM = 40;
/** Letters of languages that are written from right to left. */
const TO_THE_LEFT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/gu;

/** True if a pattern of fine lines fills an area. One screen shows them as lines, and another one as a single colour. */
function isTooFine({ backgroundImage, backgroundSize, backgroundRepeat }: CSSStyleDeclaration): boolean {
  if (!backgroundImage.includes("gradient(")) return false;
  const isFine = (size: string | undefined) => /^[\d.]+px$/.test(size ?? "") && px(size) > 0 && px(size) < FINE;
  const repeats = backgroundRepeat.split(", ");
  const sizes = backgroundSize.split(", ");
  let lines = 0;
  const isTiled = layersOf(backgroundImage).some((layer, index) => {
    // Pieces of one colour are one area on every screen.
    const [first, ...others] = colorsIn(layer).map(String);
    if (first === undefined || others.every((color) => color === first)) return false;
    const [width, height] = sizes[index % sizes.length]!.split(" ");
    const repeat = repeats[index % repeats.length]!;
    // Some draw nothing but a line below a link.
    if (repeat === "repeat-x" && isFine(height) || repeat === "repeat-y" && isFine(width)) return (lines += 1) > 3;
    return /^repeat(?:-x)?(?:$| )/.test(repeat) && isFine(width) || /^repeat(?:-y)?$|^\S+ repeat$/.test(repeat) && isFine(height);
  });
  return isTiled || [...backgroundImage.matchAll(/repeating-[\w-]+\((?:[^()]|\([^()]*\))*\)/g)].some(([pattern]) => {
    const places = [...pattern.matchAll(/([\d.]+)px/g)].map(([, place]) => Number(place));
    return places.length > 0 && Math.max(...places) < FINE;
  });
}

interface Unknown {
  /** Does not count for text in this element. */
  readonly element: Element | null;
  /** Part of the time in which it is there. */
  readonly share: number;
  /** Set if it is a part of the page that moves. */
  readonly motion: Restless | null;
  /** Set if it is the gradient of a box that moves against the box. */
  readonly ground?: Element;
}

/** True unless the page alone says how large a picture is. It could bring along any size. */
function isUnsized(element: Element): boolean {
  const sizes = element.computedStyleMap();
  const isLength = (name: string) => /^[\d.]+(?:px|%)$/.test(String(sizes.get(name)));
  const { objectFit, overflowX, overflowY } = getComputedStyle(element);
  return !["width", "height"].every(isLength) || !["min-width", "min-height"].every((name) => String(sizes.get(name)) === "auto" || isLength(name))
    || !/^(?:fill|contain|scale-down)$/.test(objectFit) && [overflowX, overflowY].includes("visible");
}

/** Where a picture can be that has no size yet. It grows away from the edge of the window to which it is nearer. */
const openEnded = (box: Box): Box => ({
  ...box, bottom: Math.max(box.bottom, box.top + WINDOW.height),
  ...(atMiddle(box).x > WINDOW.width / 2 ? { left: Math.min(box.left, box.right - WINDOW.width) } : { right: Math.max(box.right, box.left + WINDOW.width) }),
});

/**
 * Things from other servers, which this check does not load, and things that move. Nobody knows what they cover or
 * what stands on them. Panes that change what is behind them are missing in the picture.
 */
function unknownBoxes(doc: Document, view: Window, { restless }: Settled): BoxIndex<Unknown> {
  const boxes = new BoxIndex<Unknown>();
  const owner = groundOwner(doc, view);
  const isUnknownStyle = (element: Element, part: string | null) => {
    const style = view.getComputedStyle(element, part);
    const { backgroundImage, backgroundAttachment, maskImage, borderImageSource, listStyleImage, content, filter } = style;
    return [backgroundImage, maskImage, borderImageSource, ...(part === "::marker" ? [listStyleImage] : []), content, filter].some((value) => EXTERNAL.test(value) || value.includes("url(") && [...value.matchAll(/url\("([^"]*)"\)/g)].some(([, url]) => isMoving(url!)))
      || isTooFine(style)
      // It moves against the page, except for the one behind everything.
      || element !== owner && backgroundImage !== "none" && backgroundAttachment.includes("fixed") && (part !== null || backgroundImage.includes("url("));
  };
  // What happens in a drawing or to a part of an element can concern its own text, too.
  for (const motion of restless) boxes.add(motion.box, { element: motion.part || motion.source instanceof (view as unknown as typeof globalThis).Element ? null : motion.element, share: motion.share, motion });
  const add = (box: Box, element: Element | null) => boxes.add(box, { element, share: 1, motion: null });
  if (owner && isUnknownStyle(owner, null)) add({ left: 0, top: 0, right: 2 * WINDOW.width, bottom: heightOf(doc) }, null);
  for (const element of doc.body.querySelectorAll("*")) {
    const url = element.localName === "img" ? (element as HTMLImageElement).currentSrc || element.getAttribute("src") : element.matches("input[type='image' i]") ? element.getAttribute("src")
      : element.localName === "image" ? element.getAttribute("href") ?? element.getAttribute("xlink:href") : null;
    const isPicture = element.matches(MISSING) || url !== null && (!/^data:/i.test(url) || isMoving(url));
    const { backgroundImage, backgroundAttachment, listStylePosition, display } = view.getComputedStyle(element);
    const hasPicture = display.includes("list-item") && isUnknownStyle(element, "::marker");
    const isUnknown = isPicture || isUnknownStyle(element, null);
    const isPane = (part: string | null) => !/^(?:none)?$/.test(view.getComputedStyle(element, part).backdropFilter);
    const places = [...element.getClientRects()].map(({ left, top, right, bottom, width, height }) => ({ left, top, right, bottom, width, height }));
    for (const part of PARTS) {
      if (/^(?:none|normal)$/.test(view.getComputedStyle(element, part).content) || !isUnknownStyle(element, part) && !(isPane(part) && !view.getComputedStyle(element, part).zIndex.startsWith("-"))) continue;
      const box = partBox(view, element, part);
      const { content, position } = view.getComputedStyle(element, part);
      const isLoose = EXTERNAL.test(content) && [position, view.getComputedStyle(element).position].some((value) => /absolute|fixed/.test(value));
      for (const place of box ? [box] : places) add(isLoose ? openEnded(place) : place, null);
    }
    if (element !== owner && backgroundImage.includes("gradient(") && backgroundAttachment.includes("fixed")) for (const place of places) boxes.add(place, { element: null, share: 1, motion: null, ground: element });
    // The sign of an entry stands before it.
    if (hasPicture && !isUnknown && listStylePosition === "outside") for (const place of places) add({ ...place, left: place.left - SIGN_ROOM, right: place.left }, null);
    if (!isUnknown && !hasPicture && !isPane(null)) continue;
    for (const { left, top, right, bottom, width, height } of places) {
      // A picture has no size until it is loaded. Laid over the page, it could cover anything. One in the background never makes a box larger.
      const { position, content, borderImageSource, borderImageOutset } = view.getComputedStyle(element);
      const isLoose = /absolute|fixed/.test(position) || element.matches("svg image") && view.getComputedStyle(element.closest("svg")!).overflow !== "hidden";
      const isOpen = Math.min(width, height) < 24 && isLoose && (hasPicture || (isPicture || EXTERNAL.test(content)) && isUnsized(element))
        // This one can be drawn far around its box.
        || EXTERNAL.test(borderImageSource) && /[1-9]/.test(borderImageOutset);
      if (isOpen) add(openEnded({ left, top, right, bottom }), null);
      else if (isUnknown || hasPicture && isLoose) add({ left, top, right, bottom }, null);
      else if (isPane(null)) add({ left, top, right, bottom }, element);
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
  /** Texts that only a rule adds to the page. */
  readonly generated: readonly string[];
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
  const isStuck = (word: Word) => word.boxes.some((line) => isTrapped(line, bars.map(({ box }) => box), ...wayOf(line, heightOf(doc))));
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
  showVisited(doc);
  // This check writes into the page itself, which rules can notice.
  const isDifferent = watch(doc, selectorsOf(rulesOf(doc)).filter((selector) => /:has\(|\[\s*style/.test(selector)));
  const settled = settle(doc, view);
  if (settled.isUnsure || hasWildParts(doc) || isDifferent()) limits.add("effects");
  const { tokens, generated } = readTokens(doc, view);
  const passages = tokens.filter((token): token is Passage => typeof token !== "string");
  const end = lowerEnd(doc, passages);
  const unknown = unknownBoxes(doc, view, settled);
  const byStyle = new Map<Passage, ReturnType<typeof hiddenReason>>();
  const styleReason = (passage: Passage) => {
    // The colours and sizes of a drawing follow other rules.
    if (!byStyle.has(passage)) byStyle.set(passage, passage.element.closest("svg") ? "unsure" : hiddenReason(passage.node, passage.element, view, false));
    return byStyle.get(passage)!;
  };
  const words = passages.flatMap((passage) => passage.words);
  const { reach } = settled;
  const inRow = words.flatMap(({ boxes: [box] }) => (box && box.left < reach.end ? [box] : [])).sort((a, b) => a.left - b.left);
  // There must be no large gap on the way.
  let filled: number = WINDOW.width;
  const hasGap = inRow.some(({ left, right }) => {
    const isFar = left > filled + WINDOW.width;
    filled = Math.max(filled, right);
    return isFar;
  });
  const isSideways = !hasGap && inRow.filter(({ left }) => left >= reach.right).length > words.length * SIDEWAYS;

  let prints = await lookAt(doc, view, passages, settled).catch(() => null);
  if (prints?.isCut) limits.add("too_many_pages");
  if (prints?.isAstray) prints = null;
  // If no word shows at all, the picture may be wrong, and not the page.
  if (passages.length > 0 && !passages.some(({ words }) => words.some((word) => hasLetters(word) && prints?.printOf(word) === "clear"))) limits.add("effects");

  const reasonOf = (passage: Passage, word: Word): HiddenReason | null => {
    const { element, node } = passage;
    const style = styleReason(passage);
    // What a turn or a change of size makes of the letters is judged here.
    const named = style === "unsure" || style === "tiny_font" ? null : style;
    if (word.boxes.length === 0) return named ?? "not_rendered";
    if (settled.lost.get(node)?.has(word.start)) return named ?? "off_canvas";
    if (word.boxes.every((box) => atMiddle(box).x <= reach.left || atMiddle(box).y <= 0 || atMiddle(box).x >= reach.right || atMiddle(box).y >= end)) return "off_canvas";
    if (drawnSize(element, view) < MIN_SIZE || isSqueezed(word, element, view)) return "tiny_font";
    const print = prints?.printOf(word) ?? null;
    if (print === "unknown") limits.add("effects");
    if (print === null || print === "unknown") return named;
    // The ink can be that of a line through the text.
    if (print === "clear") return (named === "transparent" || named === "low_contrast") && isDecorated(element, view) ? named : null;
    return named && named !== "off_canvas" ? named : REASONS[print];
  };
  const judgeWord = (passage: Passage, word: Word): HiddenReason | null => {
    const reason = reasonOf(passage, word);
    const { element } = passage;
    const comesUp = settled.keepsMoving(element) || settled.backs.some((box) => box.contains(element)) || word.boxes.some((box) => settled.isAside(element, box))
      || isSideways && word.boxes.some(({ left }) => left >= reach.right && left < reach.end);
    if (!reason || !settled.comesAndGoes(element) && !(BY_PICTURE.has(reason) && comesUp)) return reason;
    // It may come into view at another moment, or at another place.
    if (hasLetters(word)) limits.add("effects");
    return null;
  };

  /** Words that are seen, by their places. */
  const shown = new BoxIndex<Word>();
  const lines: { block: Element; end: Box | undefined; label: Element | null; isCap: boolean; text: string }[] = [];
  const hidden: HiddenText[] = [];
  let gap: "" | " " | "\n" = "";
  const write = (element: Element, { text, boxes }: Word) => {
    let block: Element = element;
    let label: Element | null = null;
    let isCap = false;
    for (let current: Element | null = element; current; current = current.parentElement) {
      const { display, float } = view.getComputedStyle(current);
      block = current;
      if (/^inline-/.test(display)) label = current;
      if (!BLOCK_DISPLAY.test(display)) continue;
      // A large first letter beside the text belongs to it.
      if (float !== "left" || letterCount(current.textContent!) !== 1) break;
      isCap = true;
    }
    const last = lines.at(-1);
    const [first] = boxes;
    const isNear = last?.end !== undefined && first !== undefined && !isApart(last.end, first, true);
    // Letters of a name that move one by one are often boxes of their own.
    const isSpelled = isNear && gap === "" && last.block.parentElement === block.parentElement && [text, last.text].some((part) => /(?:^|\s)\S$/.test(part)) && /flex/.test(view.getComputedStyle(block.parentElement ?? block).display);
    if (!last || last.block !== block && !isSpelled || gap === "\n") lines.push({ block, end: boxes.at(-1), label, isCap, text });
    else {
      last.text += `${gap || (!last.isCap && first && last.end && isApart(last.end, first, last.label !== label || element.namespaceURI !== block.ownerDocument.body.namespaceURI) ? " " : "")}${text}`;
      last.block = block;
      last.end = boxes.at(-1);
      last.label = label;
      last.isCap = isCap;
    }
    gap = "";
  };
  const behind = new Behind(view, settled.restless.map(({ element }) => element));
  const isBehind = ({ element: mover, part, isSteady }: Restless, element: Element, place: Box) => isSteady && (part !== null || behind.isSilent(mover)) && behind.isHarmless(mover, element, place, part);
  const liesOnUnknown = (word: Word, element: Element) => word.boxes.some((box) => {
    const found = new Map([...unknown.near(box)].filter(({ value }) => !value.element?.contains(element)).map(({ value, box: place }) => [value, Math.min(1, coveredShare(box, place) / COVER)]));
    const isHarmless = ({ motion, ground }: Unknown) => (motion ? isBehind(motion, element, box) : ground?.contains(element) === true && behind.isReadableOnImage(ground, element));
    const sum = [...found].reduce((all, [value, part]) => (isHarmless(value) ? all : all + value.share * part * (value.motion?.opacity ?? 1)), 0);
    if (sum >= MAX_ABSENCE) return true;
    // The word can be readable in the picture only because something is behind it just then.
    const resting = [...found].reduce((all, [{ motion }, part]) => {
      if (!motion?.isAtRest || motion.opacity < 0.1) return all;
      const time = [...found].reduce((sum, [{ share, motion: other }]) => sum + (other?.source === motion.source && other.opacity >= motion.opacity * 0.7 ? share : 0), 0);
      return time < 1 - MAX_ABSENCE ? all + part : all;
    }, 0);
    return resting >= 1 && !behind.standsAlone(element, box);
  });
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
        if (settled.bars.every((bar) => !bar.element.contains(token.element)) && !word.boxes.some((box) => settled.isAside(token.element, box))) {
          // Two words in one place cannot be read, unless they are the same or one is a large sign behind the other.
          const isDouble = ({ value, box }: { readonly value: Word; readonly box: Box }) => value.text !== word.text && word.boxes.some((own) => overlapShare(own, box) > 0.6 && isAsHigh(own, box));
          if (word.boxes.some((box) => [...shown.near(box)].some(isDouble))) limits.add("effects");
          for (const box of word.boxes) shown.add(box, word);
        }
        if (/override/.test(style.unicodeBidi) && /[\p{L}\p{N}]/u.test(style.direction === "rtl" ? word.text.replace(TO_THE_LEFT, "") : word.text.match(TO_THE_LEFT)?.join("") ?? "") || !/^(?:none)?$/.test(style.getPropertyValue("-webkit-text-security")) || settled.isBent(token.element) || isSmeared(token.element, view) || settled.isRare(token.element) || liesOnUnknown(word, token.element)) limits.add("effects");
        continue;
      }
      if (BY_PICTURE.has(state) && liesOnUnknown(word, token.element)) limits.add("effects");
      if (run?.reason === state) run.text += `${between ? " " : ""}${word.text}`;
      else if (hasLetters(word)) hidden.push(run = { reason: state, text: word.text });
    }
    const rest = token.node.data.slice(end);
    if (/\s/.test(rest)) gap = gap === "\n" || isPre && rest.includes("\n") ? "\n" : " ";
  }
  if (unknown.isFull || shown.isFull) limits.add("effects");
  const { CSSImportRule, CSSFontFaceRule } = view as unknown as typeof globalThis;
  if (rulesOf(doc).some((rule) => rule instanceof CSSImportRule || rule instanceof CSSFontFaceRule && isLoadedFont(rule))) limits.add("external_styles");
  const text = lines.map((line) => line.text.trim()).filter(Boolean).join("\n");
  if (letterCount(text) < 50 && doc.body.querySelector("img,svg,canvas,object,embed,video,iframe,frame")) limits.add("pictures");
  return { text, hidden, generated: [...generated], limits: [...limits] };
}

const isAsHigh = (one: Box, other: Box): boolean => Math.min(one.bottom - one.top, other.bottom - other.top) > 0.6 * Math.max(one.bottom - one.top, other.bottom - other.top);

/** Labels in a row are often kept apart by nothing but room, or by the end of the line. */
function isApart(last: Box, next: Box, areLabels: boolean): boolean {
  const isSameLine = next.top < last.bottom && last.top < next.bottom;
  return isSameLine ? Math.max(next.left - last.right, last.left - next.right) > (next.bottom - next.top) * MIN_ROOM : areLabels;
}

/** Lines and signs that belong to a text have ink of their own. That of an ordinary line below it is too little to be taken for letters. */
function isDecorated(element: Element, view: Window): boolean {
  const { textEmphasisStyle, fontSize } = view.getComputedStyle(element);
  if (!/^(?:none)?$/.test(textEmphasisStyle)) return true;
  for (let outer: Element | null = element; outer; outer = outer.parentElement) {
    const { textDecorationLine, textDecorationStyle, textDecorationThickness, textUnderlineOffset } = view.getComputedStyle(outer);
    if (/through|over/.test(textDecorationLine) || textDecorationLine !== "none" && (textDecorationStyle !== "solid" || px(textDecorationThickness) > px(fontSize) * 0.15 || px(textUnderlineOffset) < 0)) return true;
  }
  return false;
}

/** Changes of a drawing that leave no letter as it was. */
const WARPS = "feDisplacementMap,feTurbulence,feMorphology,feImage,feTile,feConvolveMatrix,feDiffuseLighting,feSpecularLighting";

/** Blurred so much that letters run into each other, or changed by a filter that nobody can foresee. */
function isSmeared(element: Element, view: Window): boolean {
  const { fontSize, textShadow, webkitTextFillColor } = view.getComputedStyle(element);
  const most = px(fontSize) * MAX_BLUR;
  if (parseColor(webkitTextFillColor)[3] < 0.1 && [...textShadow.matchAll(/px [\d.-]+px ([\d.]+)px/g)].some(([, blur]) => Number(blur) > most)) return true;
  // One blur after the other adds up.
  let sum = 0;
  for (let outer: Element | null = element; outer; outer = outer.parentElement) {
    const { filter } = view.getComputedStyle(outer);
    for (const [, blur] of filter.matchAll(/blur\(([\d.]+)px/g)) sum += Number(blur) ** 2;
    for (const [, name] of filter.matchAll(/url\("#([^"]+)"\)/g)) {
      const source = outer.ownerDocument.getElementById(name!);
      if (source?.querySelector(WARPS)) return true;
      // For a shadow, the text itself is laid over the blur again.
      const top = source?.querySelector("feMergeNode[in='SourceGraphic'],feBlend[in='SourceGraphic'],feComposite[in='SourceGraphic']:not([operator='in'],[operator='out'],[operator='xor'],[operator='arithmetic'])");
      for (const blur of source?.querySelectorAll("feGaussianBlur") ?? []) {
        if (top && blur.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING) continue;
        if (source!.getAttribute("primitiveUnits") === "objectBoundingBox") return true;
        sum += Math.max(...(blur.getAttribute("stdDeviation") ?? "0").trim().split(/[\s,]+/).map(px)) ** 2;
      }
    }
  }
  return Math.sqrt(sum) > most;
}

/** A font from another server, if no earlier entry of its list is part of the file. */
const isLoadedFont = ({ style }: CSSFontFaceRule): boolean => {
  const [first] = style.getPropertyValue("src").match(/url\(\s*["']?.{5}/gi) ?? [];
  return first !== undefined && !/data:$/i.test(first);
};

/** Letters pushed into each other by spacing or squeezed flat. Turned lines are high instead of wide. */
function isSqueezed({ text, boxes }: Word, element: Element, view: Window): boolean {
  const letters = letterCount(text);
  const { fontSize, letterSpacing } = view.getComputedStyle(element);
  const size = drawnSize(element, view);
  return letters >= 2 && px(letterSpacing) < px(fontSize) * -0.25 || letters >= 3 && boxes.reduce((sum, { left, right, top, bottom }) => sum + Math.max(right - left, bottom - top > size * 2 ? bottom - top : 0), 0) < letters * size * MIN_ADVANCE;
}

/** Style sheets for print never change the page on a screen, unless a script turns them on. */
const mediaOf = (link: Element): string[] => (link.hasAttribute("onload") ? ["all"] : /\balternate\b/i.test(link.getAttribute("rel")!) ? [] : [link.getAttribute("media") ?? "all"]);

/** `isXml` is for files that are named as such. */
export async function inspectHtml(html: string, isXml = false): Promise<Inspection> {
  const { doc: source, notes, lost, isUnsure } = readSource(html, isXml);
  const side = sideTexts(source, notes, lost);
  const limits = new Set<LimitId>();
  if (source.querySelector("script:not([type*='json' i])")) limits.add("scripts");
  const sheets = [...source.querySelectorAll("link[rel~='stylesheet' i]")].flatMap(mediaOf);
  // Parts of a page can have an inner page of their own, which decides what of them shows.
  if (isUnsure || source.querySelector("template[shadowrootmode]")) limits.add("effects");
  if (disarm(source)) limits.add("effects");
  if (shorten(source)) limits.add("too_many_pages");
  const page = await openQuietly(source, sheets);
  for (const limit of page.limits) limits.add(limit);
  const isShown = shownIn(page.text);
  const more = page.generated.map((text): SideText => ({ place: "Style sheet", text })).filter(({ text }) => !side.some((entry) => entry.text.includes(text)));
  return { kind: "html", visibleText: page.text, hidden: page.hidden, side: [...side, ...more].filter(({ text }) => !isShown(text)), limits: [...limits] };
}
