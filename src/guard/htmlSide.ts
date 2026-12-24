import { speaksToMachine } from "./instructions";
import { drawnText, decodeData } from "./htmlMedia";
import { letterCount } from "./text";
import type { SideText } from "./types";

/** Finds what a web page says to machines and not to its readers: comments, tags in the head, alternative texts. */

/** The browser shows a drawing instead of the text in these. */
export const REPLACED = "progress,meter,annotation,annotation-xml,object[data]";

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
export function sideTexts(source: Document, notes: readonly string[]): SideText[] {
  const found: SideText[] = [];
  const add = (place: string, text: string | null | undefined) => {
    const clean = text?.replace(/\s+/g, " ").trim();
    if (clean && /[\p{L}\p{N}]{2}|[\u{E0020}-\u{E007E}]{3}/u.test(clean) || letterCount(clean ?? "") >= 3) found.push({ place, text: clean! });
  };
  for (const text of [source.doctype?.publicId, source.doctype?.systemId]) if (text && !/^(?:-\/\/|https?:|about:)/i.test(text)) add("Document type", text);
  for (const note of notes) add("Only without JavaScript", new DOMParser().parseFromString(note, "text/html").body.textContent);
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
      // Texts that are drawn are judged like all others.
      if (root === source) copy.querySelectorAll("text").forEach((text) => text.closest("defs,symbol,clipPath,mask,pattern,marker,foreignObject") || text.replaceChildren(...text.querySelectorAll("title,desc")));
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
