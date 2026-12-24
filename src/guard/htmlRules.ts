/**
 * A web page is drawn as part of an SVG picture. Some selectors mean something else there: `:root` is the picture,
 * names in capitals fit nothing, and a marker around a text makes the element next to it the second child. This
 * compares which rules apply in the page and in the picture. Where they differ, the values of the page are written down.
 */

export function rulesOf(doc: Document): CSSRule[] {
  const inner = (rules: CSSRuleList): CSSRule[] => [...rules].flatMap((rule) => [rule, ...("cssRules" in rule ? inner(rule.cssRules as CSSRuleList) : [])]);
  return [...doc.styleSheets].flatMap((sheet) => inner(sheet.cssRules));
}

/** Parts such as `::before` belong to an element, but are none. */
export type Part = "::before" | "::after" | "::first-letter" | "::first-line" | "::marker";

interface Matcher {
  /** Elements the rule is for, or that a part of them is styled by. */
  readonly selector: string;
  readonly parts: readonly Part[];
  readonly names: readonly string[];
}

const PART = /\\.|::?(before|after|first-letter|first-line)(?![\w-])|::([\w-]+)(?:\([^()]*\))?/gi;

function matcherOf(selector: string, style: CSSStyleDeclaration): Matcher {
  const parts = new Set<Part>();
  const plain = selector.replace(PART, (match, old: string | undefined, name: string | undefined, place: number) => {
    if (match.startsWith("\\")) return match;
    if (old || name === "marker") parts.add(`::${(old ?? name)!.toLowerCase()}` as Part);
    return place === 0 || /[\s>+~,(]/.test(selector[place - 1]!) ? "*" : "";
  });
  return { selector: plain, parts: [...parts], names: [...style] };
}

/** All style rules, the inner ones with the selector they have together with the outer ones. */
function matchersOf(doc: Document): Matcher[] {
  const found: Matcher[] = [];
  const read = (rules: CSSRuleList, outer: string | null) => {
    for (const rule of rules) {
      let selector = outer;
      if ("selectorText" in rule && "cssRules" in rule) {
        const own = String(rule.selectorText);
        selector = outer === null ? own : own.replaceAll("&", `:is(${matcherOf(outer, (rule as CSSStyleRule).style).selector})`);
      }
      if (selector !== null && "style" in rule) found.push(matcherOf(selector, rule.style as CSSStyleDeclaration));
      if ("cssRules" in rule) read(rule.cssRules as CSSRuleList, selector);
    }
  };
  for (const sheet of doc.styleSheets) read(sheet.cssRules, null);
  return found;
}

/** Selectors made of plain names in small letters mean the same everywhere. */
const isFragile = (selector: string): boolean => {
  const rest = selector.replace(/\\[^]/g, "_").replace(/[.#][^\s.#:[\]()>+~,*|&]+/g, "");
  return /[:[+~|]|(?:^|[^\w-])(?:svg|rect|foreignobject)(?![\w-])/.test(rest);
};

/** Names in capitals fit in HTML files, but not in a picture. The browser gives them back in small letters. */
function capitalNames(doc: Document): (selector: string) => boolean {
  const names = new Set([...doc.querySelectorAll("style")].flatMap(({ textContent }) => [...textContent.matchAll(/(?<![\w.#:@\\-])[a-z]*[A-Z][\w-]*/g)].map(([name]) => name.toLowerCase())));
  return (selector) => names.size > 0 && selector.replace(/\\[^]/g, "_").replace(/[.#:][^\s.#:[\]()>+~,*|&]+/g, "").match(/[a-z][\w-]*/g)?.some((name) => names.has(name)) === true;
}

function matchesOf(root: ParentNode, selector: string): ReadonlySet<Element> {
  try {
    return new Set(root.querySelectorAll(selector));
  } catch {
    return new Set();
  }
}

export interface Difference {
  /** Number of the element in the order of the file. */
  readonly index: number;
  /** Null for the element itself. */
  readonly part: Part | null;
  readonly names: ReadonlySet<string>;
}

/** Properties whose rules apply in only one of the two documents. Both lists hold the same elements in the same order. */
export function compareRules(page: Document, elements: readonly Element[], picture: Document, twins: readonly Element[]): Difference[] {
  const found = new Map<string, { index: number; part: Part | null; names: Set<string> }>();
  const hasCapitals = capitalNames(page);
  for (const { selector, parts, names } of matchersOf(page)) {
    if (names.length === 0) continue;
    const isCapital = hasCapitals(selector);
    if (!isCapital && !isFragile(selector)) continue;
    const here = matchesOf(page, selector);
    const there = isCapital ? new Set<Element>() : matchesOf(picture, selector);
    if (here.size === 0 && there.size === 0) continue;
    for (const [index, element] of elements.entries()) {
      if (here.has(element) === there.has(twins[index]!)) continue;
      for (const part of [null, ...parts]) {
        const key = `${index}${part ?? ""}`;
        let entry = found.get(key);
        if (!entry) found.set(key, entry = { index, part, names: new Set() });
        for (const name of names) entry.names.add(name);
      }
    }
  }
  return [...found.values()];
}

const VIEW_SIZES = /url\((?:"[^"]*"|'[^']*'|[^)]*)\)|\/\*[^]*?\*\/|(?:[^{};"']|"[^"\n]*"|'[^'\n]*')*\{|"(?:\\[^]|[^"\\])*"|'(?:\\[^]|[^'\\])*'|(?<!\w)((?:\d*\.)?\d+(?:e[+-]?\d+)?)[sld]?v(h|b|min|max)\b/gi;

/** Sizes measured by the height of the window, in pixels, because a drawn piece is higher than the window. */
export const fixSizes = (css: string, window: { readonly width: number; readonly height: number }): string =>
  /\dv[hbm]|\d[sld]v/i.test(css)
    ? css.replace(VIEW_SIZES, (match, share: string | undefined, side: string | undefined) =>
      (share && side ? `${(Number(share) * (side.toLowerCase() === "max" ? window.width : window.height)) / 100}px` : match))
    : css;
