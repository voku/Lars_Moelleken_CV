import { parsedRules, selectorsOf, watch } from "./htmlSelectors";

/** Reads the source of a web page, and prepares it so that opening it can neither load nor run nor mislead anything. */

/** More than any CV has. What comes after is cut off. */
const MAX_WORDS = 10_000;
const MAX_ELEMENTS = 20_000;

/** What stands in one of these is mere text up to its end. */
const RAW = /^(?:script|style|textarea|title|iframe|xmp|noembed|noframes|noscript)$/i;
const FILLER = "<meta>";
const ATTRIBUTE = /[\s/]*(?:>|[^\s/>][^\s/>=]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|(?!["'])[^\s>]*))?)/y;

export interface Source {
  readonly doc: Document;
  /** What stands in each `<noscript>`. */
  readonly notes: readonly string[];
  /** A normal tab could read the file in another way. */
  readonly isUnsure: boolean;
}

/**
 * In a normal tab, where scripts are allowed, the inside of a `<noscript>` is text without any meaning. The parser
 * here takes it for a part of the page. Some of it could even break out of its place, so it is taken out before.
 */
function takeOut(html: string): { readonly rest: string; readonly notes: string[] } {
  const notes: string[] = [];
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
      place = /[!?/]/.test(html[place + 1] ?? "") ? Math.max(place + 1, html.indexOf(">", place)) : place + 1;
      continue;
    }
    place += tag[0].length;
    for (let part = next(ATTRIBUTE, place); part; part = next(ATTRIBUTE, place)) {
      place += part[0].length;
      if (part[0].endsWith(">") && /^[\s/]*>$/.test(part[0])) break;
    }
    const [, slash, name = ""] = tag;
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
  return { rest: rest + html.slice(copied), notes };
}

/** Browsers read files that are named as XHTML by the strict rules of XML. */
export function readSource(html: string, isXml: boolean): Source {
  if (isXml) {
    const doc = new DOMParser().parseFromString(html, "application/xhtml+xml");
    if (!doc.querySelector("parsererror") && doc.documentElement.localName === "html" && doc.body) {
      if (!doc.head) doc.documentElement.prepend(doc.createElement("head"));
      // Style sheets can stand before the page, too. They are not read here.
      return { doc, notes: [], isUnsure: [...doc.childNodes].some(({ nodeName }) => nodeName === "xml-stylesheet") };
    }
  }
  const { rest, notes } = takeOut(html);
  const doc = new DOMParser().parseFromString(rest, "text/html");
  const found = [doc, ...[...doc.querySelectorAll("template")].map(({ content }) => content)].flatMap((root) => [...root.querySelectorAll("noscript")]);
  // With an error in it, a browser shows a strict file up to there at most.
  return { doc, notes, isUnsure: isXml || found.length !== notes.length || found.some(({ innerHTML }, index) => innerHTML !== (notes[index] === "" ? "" : FILLER)) };
}

/** A form lets its fields, and a document its forms and pictures, replace functions of the same name. */
const isClobbering = (name: string): boolean => name in HTMLFormElement.prototype || name in Document.prototype;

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
 * Takes out what could reach other servers in spite of the policy (some links do), what shows only without
 * scripts, and names that could mislead this check. The elements stay, because rules of the page can count them.
 * Returns true if the page may look different after that.
 */
export function disarm(source: Document): boolean {
  const rules = parsedRules(source);
  const selectors = selectorsOf(rules);
  const isDifferent = watch(source, selectors.filter((selector) => /[[#]|:has\(|:empty|noscript|canvas|noframes/.test(selector)));
  const asksFor = (sign: RegExp) => selectors.some((selector) => sign.test(selector));
  // Scripts are switched off here, and some rules can ask for that.
  let isUnsure = rules.some(({ cssText }) => /\(\s*scripting\b/i.test(cssText)) || [...source.querySelectorAll("[media],[style]")].some((element) => /\(\s*scripting\b/i.test(`${element.getAttribute("media")} ${element.getAttribute("style")}`))
    || source.querySelector("[autofocus]") !== null && asksFor(/:focus/);
  source.querySelectorAll("[autofocus]").forEach((element) => element.removeAttribute("autofocus"));
  for (const meta of source.querySelectorAll("meta[http-equiv]")) {
    const name = meta.getAttribute("http-equiv")!.trim().toLowerCase();
    const content = meta.getAttribute("content") ?? "";
    isUnsure ||= name === "refresh" && /url/i.test(content) || name === "default-style" && content !== "" || name === "content-language" && asksFor(/:lang\(/)
      || name === "content-security-policy" && isBlocking(content, source);
  }
  for (const element of source.querySelectorAll("script,link,base,meta,iframe,frame")) {
    for (const { name } of [...element.attributes]) if (/^(?:src|srcdoc|href|xlink:href|rel|target|http-equiv|type|imagesrcset)$/i.test(name)) element.removeAttribute(name);
    if (element.localName === "script") {
      element.setAttribute("type", "text/plain");
      element.textContent = "";
    }
  }
  source.querySelectorAll("noscript,noframes,canvas").forEach((element) => element.replaceChildren());
  const comments = source.createTreeWalker(source, NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_PROCESSING_INSTRUCTION);
  const notes: Node[] = [];
  while (comments.nextNode()) notes.push(comments.currentNode);
  for (const note of notes) note.parentNode!.removeChild(note);

  for (const element of source.querySelectorAll("*")) {
    for (const { name, value } of [...element.attributes]) {
      if (/^(?:id|name)$/.test(name) && isClobbering(value) && /^(?:form|img|iframe|embed|object|input|button|select|textarea|fieldset|output)$/.test(element.localName)) element.setAttribute(name, `field-${value}`);
    }
    if (element.localName !== "marquee") continue;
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
