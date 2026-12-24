/** Finds rules of a web page that mean something else while this check looks at the page. */

type StyleRule = CSSStyleRule & { readonly cssRules?: CSSRuleList };

/** All rules, with those inside other rules. */
export function inner(rules: CSSRuleList): CSSRule[] {
  const found: CSSRule[] = [];
  const open = [...rules].reverse();
  while (open.length > 0) {
    const rule = open.pop()!;
    found.push(rule);
    if ("cssRules" in rule) open.push(...[...rule.cssRules as CSSRuleList].reverse());
  }
  return found;
}
export const rulesOf = (doc: Document): CSSRule[] => [...doc.styleSheets].flatMap((sheet) => inner(sheet.cssRules));

/** The rules of a page that is not open yet. */
export function parsedRules(source: Document): CSSRule[] {
  return [...source.querySelectorAll("style")].flatMap(({ textContent }) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(textContent!);
    return inner(sheet.cssRules);
  });
}

const isStyleRule = (rule: CSSRule): rule is StyleRule => "selectorText" in rule && "style" in rule;

/** Rules in rules can stand for selectors of any length. Nobody tells what longer ones than this find. */
const MAX_SELECTOR = 5000;
/** Stands for one of those. It finds everything. */
const TOO_LONG = ":is(*,:has(*))";

/** Selectors as the browser understands them, without the way they were written. Those inside another rule stand for a part of it. */
export function selectorsOf(rules: readonly CSSRule[]): string[] {
  const known = new Map<CSSRule, string>();
  const whole = (rule: CSSRule): string => {
    if (known.has(rule)) return known.get(rule)!;
    const own = String((rule as StyleRule).selectorText);
    let outer = rule.parentRule;
    while (outer && !isStyleRule(outer)) outer = outer.parentRule;
    const text = outer ? own.replace(/&/g, `:is(${whole(outer)})`) : own;
    known.set(rule, outer && text.length > MAX_SELECTOR ? TOO_LONG : text);
    return known.get(rule)!;
  };
  return [...new Set(rules.filter(isStyleRule).map(whole))];
}

/** Pictures and forms can have names that take the place of functions of the page itself. */
export const findIn = (root: Document | DocumentFragment, selector: string): Element[] =>
  [...(root instanceof DocumentFragment ? DocumentFragment : Document).prototype.querySelectorAll.call(root, selector)];

const findAll = (doc: Document, selector: string): Element[] => {
  try {
    return findIn(doc, selector);
  } catch {
    return [];
  }
};

/** Remembers what the selectors find. The answer tells whether they find something else in the body by now. */
export function watch(doc: Document, selectors: readonly string[]): () => boolean {
  if (selectors.includes(TOO_LONG)) return () => true;
  const look = () => selectors.map((selector) => findAll(doc, selector.replace(/::[\w-]+(?:\([^)]*\))?/g, "")).filter((element) => !Element.prototype.closest.call(element, "head")));
  const before = look();
  return () => look().some((found, index) => found.length !== before[index]!.length || found.some((element, at) => element !== before[index]![at]));
}

const isSelfLink = "a[href=''],area[href='']";
const COLORS = ["color", "background-color", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "outline-color", "column-rule-color", "text-decoration-color", "text-emphasis-color", "fill", "stroke", "-webkit-text-fill-color", "-webkit-text-stroke-color"];

/**
 * A link to the page itself has been visited as soon as the page is open. A browser shows its colours but does not
 * tell them, so this turns the rules for them into ordinary ones.
 */
export function showVisited(doc: Document): void {
  for (const link of doc.querySelectorAll("a,area")) if (link.getAttribute("href")?.trim() === "") link.setAttribute("href", "");
  if (!doc.querySelector(isSelfLink)) return;
  for (const rule of rulesOf(doc)) {
    if (!isStyleRule(rule) || !/:(?:visited|link)\b/.test(rule.selectorText)) continue;
    const colors = COLORS.filter((name) => rule.style.getPropertyValue(name) !== "").map((name) => `${name}:${rule.style.getPropertyValue(name)}${rule.style.getPropertyPriority(name) ? "!important" : ""}`);
    // Both keep the rank they had.
    const selector = rule.selectorText.replace(/:visited\b/g, ":where(:any-link)[href='']").replace(/:link\b/g, ":where(:any-link):not([href=''])");
    if (colors.length > 0) {
      const home = (rule.parentRule ?? rule.parentStyleSheet) as CSSStyleSheet | CSSGroupingRule;
      home.insertRule(`${selector}{${colors.join(";")}}`, [...home.cssRules].indexOf(rule) + 1);
      for (const name of COLORS) rule.style.removeProperty(name);
    }
  }
}

/** Parts this check knows, or that never show in a page that nobody has touched. */
const KNOWN_PART = /^::?(?:before|after|first-line|first-letter|marker|selection|backdrop|details-content|highlight|view-transition.*|(?:grammar|spelling)-error|target-text|search-text|column|picker|-webkit-(?:resizer|selection|scrollbar-.*|details-marker))$/i;
const PLACED = /^(?:position|inset.*|top|left|right|bottom|transform|translate|scale|zoom|margin.*)$/;
const SIZED = /^(?:(?:min-|max-)?(?:width|height|inline-size|block-size)|padding.*|border.*|outline.*|box-shadow|text-shadow|font.*|line-height|content|filter)$/;
const LENGTH = /(-?[\d.]+)(px|r?em|ch|ex|lh|vw|vh|vmin|vmax|%|in|cm|mm|pt|pc|[dls]v[hw])/g;
const IN_PIXELS: Readonly<Record<string, number>> = { px: 1, em: 16, rem: 16, ch: 8, ex: 8, lh: 20, "%": 0.4, in: 96, cm: 38, mm: 3.8, pt: 1.33, pc: 16 };
/** No part of a form is that large. In pixels. */
const LARGE = 48;

const isLarge = (name: string, value: string): boolean =>
  [...value.matchAll(LENGTH)].some(([, size, unit]) => Math.abs(Number(size)) * (IN_PIXELS[unit!] ?? 100) > LARGE)
  || /^(?:scale|zoom|transform)$/.test(name) && [...value.matchAll(/(?:^|scale\w*\(|matrix\w*\()\s*([\d.]+)/g)].some(([, by]) => Number(by) > 2)
  || PLACED.test(name) && value.includes("var(");

/** True if a rule makes something large, or moves it far. */
export const isLargeRule = (rule: CSSRule): boolean =>
  isStyleRule(rule) && [...rule.style].some((name) => (PLACED.test(name) || SIZED.test(name)) && isLarge(name, rule.style.getPropertyValue(name)));

/** True if a rule makes a part of something large that the picture of the page does not show, such as the button of a slider. */
export function hasWildParts(doc: Document): boolean {
  return rulesOf(doc).some((rule) => {
    if (!isStyleRule(rule)) return false;
    const isWild = selectorsOf([rule]).flatMap((selector) => selector.split(/,(?![^(]*\))/)).some((selector) => {
      const parts = selector.match(/::[\w-]+(?:\([^)]*\))?/g) ?? [];
      const last = parts.at(-1)?.replace(/\(.*/, "");
      if (!last || parts.length === 1 && KNOWN_PART.test(last)) return false;
      return findAll(doc, selector.replace(/::.*/, "") || "*").length > 0;
    });
    if (!isWild) return false;
    return isLargeRule(rule)
      || /::(?:scroll-|before::|after::)/.test(rule.selectorText) && !/^(?:|none|normal)$/.test(rule.style.getPropertyValue("content"));
  });
}
