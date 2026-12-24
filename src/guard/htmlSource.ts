import { findIn, isLargeRule, parsedRules, selectorsOf, watch } from "./htmlSelectors";

/** Reads the source of a web page, and prepares it so that opening it can neither load nor run nor mislead anything. */

/** More than any CV has. What comes after is cut off. */
const MAX_WORDS = 10_000;
const MAX_ELEMENTS = 20_000;

/** An attribute with a space in it, as it is written in the file. */
interface Said {
  readonly name: string;
  readonly text: string;
}

/** What stands in one of these is mere text up to its end. */
const RAW = /^(?:script|style|textarea|title|iframe|xmp|noembed|noframes|noscript)$/i;
const FILLER = "<meta>";
const OPEN_QUOTE = /[\s/]*[^\s/>][^\s/>=]*\s*=\s*(["'])/y;
const ATTRIBUTE = /[\s/]*(?:>|[^\s/>][^\s/>=]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|(?!["'])[^\s>]*))?)/y;

export interface Source {
  readonly doc: Document;
  /** What stands in each `<noscript>`. */
  readonly notes: readonly string[];
  /** Texts the parser throws away: in an end tag, under a name used twice, or in a tag without an end. */
  readonly lost: readonly string[];
  /** A normal tab could read the file in another way. */
  readonly isUnsure: boolean;
}

/**
 * In a normal tab, where scripts are allowed, the inside of a `<noscript>` is text without any meaning. The parser
 * here takes it for a part of the page. Some of it could even break out of its place, so it is taken out before.
 */
function takeOut(html: string): { readonly rest: string; readonly notes: string[]; readonly lost: string[]; readonly said: Said[] } {
  const notes: string[] = [];
  const lost: string[] = [];
  const said: Said[] = [];
  const next = (sign: RegExp, from: number) => {
    sign.lastIndex = from;
    return sign.exec(html);
  };
  let rest = "";
  let copied = 0;
  for (let place = html.indexOf("<"); place !== -1; place = html.indexOf("<", place)) {
    if (html.startsWith("<!--", place)) {
      const end = next(/--!?>/g, place + 2);
      if (!end) break;
      place = end.index + end[0].length;
      continue;
    }
    const tag = next(/<(\/?)([a-z][^\s/>]*)/iy, place);
    if (!tag) {
      const [, words = ""] = next(/<!doctype\s+(?:html\b)?([^>]*)/iy, place) ?? [];
      lost.push(words.replace(/\b(?:public|system)\b|"[^"]*"|'[^']*'/gi, " ").trim());
      place = /[!?/]/.test(html[place + 1] ?? "") ? Math.max(place + 1, html.indexOf(">", place)) : place + 1;
      continue;
    }
    const [, slash, name = ""] = tag;
    const inside = place += tag[0].length;
    const known = new Set<string>();
    const extra: string[] = [];
    let isOpen = true;
    while (isOpen) {
      const quote = next(OPEN_QUOTE, place);
      const part = quote && !html.includes(quote[1]!, place + quote[0].length) ? null : next(ATTRIBUTE, place);
      if (!part) break;
      place += part[0].length;
      isOpen = !/^[\s/]*>$/.test(part[0]);
      const key = /^[\s/]*([^\s/>][^\s/>=]*)/.exec(part[0])?.[1]!.toLowerCase() ?? "";
      if (isOpen && (slash || known.has(key))) extra.push(part[0].trim());
      else if (/\s/.test(part[0].trim())) said.push({ name: key, text: part[0].replace(/^[^=]*=\s*(["']?)([^]*)\1$/, "$2") });
      known.add(key);
    }
    lost.push(extra.join(" "));
    if (isOpen) {
      // The parser drops a tag without an end, and all that comes after it.
      lost.push(html.slice(inside));
      break;
    }
    if (slash || !RAW.test(name)) continue;
    const end = next(new RegExp(`</${name}(?=[\\s/>])`, "gi"), place)?.index ?? html.length;
    if (/^noscript$/i.test(name)) {
      notes.push(html.slice(place, end));
      // Rules can ask whether there is something in it.
      rest += html.slice(copied, place) + (end > place ? FILLER : "");
      copied = end;
    }
    place = end;
  }
  return { rest: rest + html.slice(copied), notes, lost, said };
}

const plain = (text: string): string => text.replace(/[\s\0\ufffd]+/g, " ").trim();

/** The parser ignores some tags as a whole, such as a cell outside of a table. Finds the attributes that are gone with them. */
function dropped(said: readonly Said[], doc: Document): string[] {
  const kept = new Set(rootsOf(doc).flatMap((root) => findIn(root, "*")).flatMap((element) => [...element.attributes].map(({ value }) => plain(value))));
  const isGone = (text: string) => !kept.has(plain(text));
  const read = (text: string) => (text.includes("&") ? new DOMParser().parseFromString(`<i title="${text.replace(/"/g, "&quot;")}">`, "text/html").querySelector("i")!.title : text);
  return said.filter(({ text }) => isGone(text)).map(({ name, text }) => ({ name, text: read(text) })).filter(({ text }) => isGone(text)).map(({ name, text }) => `${name}="${text.replace(/"/g, "'")}"`);
}

/** The page and the inside of all its templates. A template can turn into a part of the page. */
const rootsOf = (root: Document | DocumentFragment): (Document | DocumentFragment)[] =>
  [root, ...(findIn(root, "template") as Partial<HTMLTemplateElement>[]).flatMap(({ content }) => (content ? rootsOf(content) : []))];

/**
 * A form lets its fields, and a document its forms and pictures, replace functions of the same name. Gives those other
 * names, so that they cannot mislead this check. Returns true if a rule of the page asks for the old ones.
 */
function rename(source: Document): boolean {
  const isClobbering = (name: string | null) => name !== null && (name in HTMLFormElement.prototype || name in Document.prototype);
  // Only when the fields are done, a form answers as it should.
  const misleading = ["img,iframe,embed,object,input,button,select,textarea,fieldset,output", "form"].flatMap((kind) => rootsOf(source).flatMap((root) => findIn(root, kind)))
    .flatMap((element) => ["id", "name"].map((key) => ({ element, key, name: Element.prototype.getAttribute.call(element, key) }))).filter(({ name }) => isClobbering(name));
  if (misleading.length === 0) return false;
  const rename = ({ element, key, name }: (typeof misleading)[number], to = `field-${name!}`) => Element.prototype.setAttribute.call(element, key, to);
  for (const entry of misleading) rename(entry);
  const selectors = selectorsOf(parsedRules(source));
  const isDifferent = watch(source, selectors);
  for (const entry of misleading) rename(entry, entry.name!);
  const isAskedFor = isDifferent();
  for (const entry of misleading) rename(entry);
  return isAskedFor;
}

/** Makes a strict file look like others to this check. Returns true if a browser may show it in another way. */
function smooth(doc: Document): boolean {
  const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_CDATA_SECTION);
  const sections: Node[] = [];
  while (walker.nextNode()) sections.push(walker.currentNode);
  for (const section of sections) section.parentNode!.replaceChild(doc.createTextNode(section.nodeValue!), section);
  doc.normalize();
  const { documentElement: root, body } = doc;
  // Rules can count the elements.
  const isAskedFor = !doc.head && selectorsOf(parsedRules(doc)).some((selector) => /-child|:only|:empty|:has\(|[+~]/.test(selector));
  if (!doc.head) root.prepend(doc.createElement("head"));
  // What stands beside the body shows as well.
  const nodes = [...root.childNodes].filter((node) => node !== body && node !== doc.head && (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE && /\S/.test(node.nodeValue!)));
  const before = nodes.filter((node) => (node.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
  body.append(...nodes.filter((node) => !before.includes(node)));
  body.prepend(...before);
  // Style sheets can stand before the page, too. They are not read here.
  return isAskedFor || nodes.length > 0 || [...doc.childNodes].some(({ nodeName }) => nodeName === "xml-stylesheet");
}

/** Browsers read files that are named as XHTML by the strict rules of XML. */
export function readSource(html: string, isXml: boolean): Source {
  if (isXml) {
    const doc = new DOMParser().parseFromString(html, "application/xhtml+xml");
    const isAskedFor = rename(doc);
    if (!doc.querySelector("parsererror") && doc.documentElement.localName === "html" && doc.body) return { doc, notes: [], lost: [], isUnsure: smooth(doc) || isAskedFor };
  }
  const { rest, notes, lost, said } = takeOut(html);
  const doc = new DOMParser().parseFromString(rest, "text/html");
  const isAskedFor = rename(doc);
  const found = rootsOf(doc).flatMap((root) => findIn(root, "noscript"));
  // With an error in it, a browser shows a strict file up to there at most.
  return { doc, notes, lost: [...lost, ...dropped(said, doc)], isUnsure: isXml || isAskedFor || found.length !== notes.length || found.some(({ innerHTML }, index) => innerHTML !== (notes[index] === "" ? "" : FILLER)) };
}

/** This check takes out the rules of a page for what may be loaded. True if they would block a part of the file itself. */
function isBlocking(policy: string, source: Document): boolean {
  const rules = new Map(policy.toLowerCase().split(";").map((rule) => rule.trim().split(/\s+/)).reverse().map(([name = "", ...values]) => [name, values]));
  const allows = (name: string, value: string) => {
    const values = rules.get(name) ?? rules.get("default-src");
    return !values || values.includes(value) && !values.some((other) => /^'(?:nonce|sha\d+)-/.test(other));
  };
  const has = (selector: string) => source.querySelector(selector) !== null;
  return rules.has("sandbox") || rules.has("style-src-elem") || rules.has("style-src-attr") || !allows("style-src", "'unsafe-inline'") && has("style,[style]")
    || !(allows("img-src", "data:") && allows("font-src", "data:")) && source.documentElement.outerHTML.includes("data:");
}

/**
 * Takes out what could reach other servers in spite of the policy (some links do), and what shows only without
 * scripts. The elements stay, because rules of the page can count them.
 * Returns true if the page may look different after that.
 */
export function disarm(source: Document): boolean {
  const roots = rootsOf(source);
  const all = (selector: string) => roots.flatMap((root) => [...root.querySelectorAll(selector)]);
  const rules = parsedRules(source);
  const selectors = selectorsOf(rules);
  const isDifferent = watch(source, selectors.filter((selector) => /[[#]|:has\(|:empty|noscript|canvas|noframes/.test(selector)));
  const asksFor = (sign: RegExp) => selectors.some((selector) => sign.test(selector));
  // Scripts are switched off here, and some rules can ask for that.
  let isUnsure = rules.some(({ cssText }) => /\(\s*scripting\b/i.test(cssText)) || all("[media],[style]").some((element) => /\(\s*scripting\b/i.test(`${element.getAttribute("media")} ${element.getAttribute("style")}`))
    // A field that is chosen from the start looks as the page says. This matters only if it changes something else as well.
    || source.querySelector("[autofocus]") !== null && (asksFor(/:focus-within|:focus(?:-visible)?[^\s>+~,()]*[\s>+~)]/) || rules.some((rule) => "selectorText" in rule && /:focus/.test(String(rule.selectorText)) && isLargeRule(rule)));
  for (const element of all("[autofocus]")) element.removeAttribute("autofocus");
  for (const meta of source.querySelectorAll("meta[http-equiv]")) {
    const name = meta.getAttribute("http-equiv")!.trim().toLowerCase();
    const content = meta.getAttribute("content") ?? "";
    isUnsure ||= name === "refresh" && /url/i.test(content) || name === "default-style" && content !== "" || name === "content-language" && !source.documentElement.hasAttribute("lang") && asksFor(/:lang\(/)
      || name === "content-security-policy" && isBlocking(content, source);
  }
  for (const element of all("script,link,base,meta,iframe,frame")) {
    const address = /frame$/.test(element.localName) ? element.getAttribute("src") : null;
    for (const { name } of [...element.attributes]) if (/^(?:src|srcdoc|href|xlink:href|rel|target|http-equiv|type|imagesrcset)$/i.test(name)) element.removeAttribute(name);
    // Many rules ask for a part of the address. This one leads nowhere.
    if (address !== null) element.setAttribute("src", `about:blank#${address}`);
    if (element.localName === "script") {
      element.setAttribute("type", "text/plain");
      element.textContent = "";
    }
  }
  for (const element of all("noscript,noframes,canvas")) element.replaceChildren();
  const notes: Node[] = [];
  for (const root of roots) {
    const comments = source.createTreeWalker(root, NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_PROCESSING_INSTRUCTION);
    while (comments.nextNode()) notes.push(comments.currentNode);
  }
  for (const note of notes) note.parentNode!.removeChild(note);

  for (const element of all("marquee")) {
    // Moving text would stand somewhere else in each drawing.
    const plain = source.createElement("div");
    for (const { name, value } of element.attributes) if (/^[A-Za-z_][\w.-]*$/.test(name)) plain.setAttribute(name, value);
    plain.append(...element.childNodes);
    element.replaceWith(plain);
    isUnsure = true;
  }
  return isUnsure || isDifferent();
}

/** Cuts off the end of a giant page. Returns true if there was one. */
export function shorten(source: Document): boolean {
  const walker = source.createTreeWalker(source.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let words = 0;
  let elements = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === Node.ELEMENT_NODE) elements += 1;
    // Rules and the fonts in them are long and hold no words.
    else if (node.parentElement?.localName !== "style") words += node.nodeValue!.match(/\S{1,24}/g)?.length ?? 0;
    if (words <= MAX_WORDS && elements <= MAX_ELEMENTS) continue;
    const rest = source.createRange();
    rest.setStartBefore(node);
    rest.setEndAfter(source.body.lastChild!);
    rest.deleteContents();
    return true;
  }
  return false;
}
