import { speaksToMachine } from "./instructions";
import { drawnText, decodeData } from "./htmlMedia";
import { letterCount } from "./text";
import type { SideText } from "./types";

/** Finds what a web page says to machines and not to its readers: comments, tags in the head, alternative texts. */

/** The browser shows a drawing instead of the text in these. */
export const REPLACED = "progress,meter,annotation,annotation-xml,object[data]";
/** These parts of a drawing are only for use somewhere else, or not for the eye. */
export const NOT_DRAWN = "defs,symbol,clipPath,mask,pattern,marker,title,desc,metadata,foreignObject,script,style";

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
/** A style sheet that is written into its address. */
const SHEET = "link[rel~='stylesheet' i][href^='data:' i],link[href^='data:text/css' i]";
/** Strings in a row belong together, as in `content: "one " "two"`. */
const STRINGS = /(?:"[^"\\\n]*(?:\\.[^"\\\n]*)*"|'[^'\\\n]*(?:\\.[^'\\\n]*)*')(?:\s*(?:"[^"\\\n]*(?:\\.[^"\\\n]*)*"|'[^'\\\n]*(?:\\.[^'\\\n]*)*'))*/g;
/** Names of elements in a row are a selector. */
const ONLY_NAMES = /^(?:(?:html|body|main|section|article|nav|div|span|table|thead|tbody|tr|th|td|ul|ol|li|p|a)\s*)+$/i;
const wordCount = (text: string): number => text.match(/\p{L}{2,}/gu)?.length ?? 0;
/** Words in a name are often joined with hyphens. */
const spaced = (name: string): string => (/\s/.test(name) ? name : name.replace(/[-_]+/g, " "));
/** Longer than a technical value, or an order. */
const isUnusual = (text: string): boolean => wordCount(text) > 10 || speaksToMachine(text);

/** So many signs without a space are no words. */
const MIN_FILE = 1000;

/** Leaves out what fonts and pictures consist of, except for an order in it. */
function withoutFiles(text: string): string {
  const end = /[^\w+/=%]/g;
  let rest = "";
  let copied = 0;
  for (const { 0: head, index } of text.matchAll(/data:(?!image\/svg)[\w+./-]*(?:;[\w=-]+)*;base64,/gi)) {
    if (index < copied) continue;
    end.lastIndex = index + head.length;
    const last = end.exec(text)?.index ?? text.length;
    if (last - index < MIN_FILE) continue;
    const words = [...text.slice(index + head.length, last).matchAll(/(?:[a-z\d]{1,20}(?:[+_/=-]|%20)+){3,}[a-z\d]{1,20}/gi)].map(([run]) => run.replace(/[+_/=-]+|%20/g, " ")).filter(speaksToMachine);
    rest += [text.slice(copied, index), ...words].join(" ");
    copied = last;
  }
  return rest + text.slice(copied);
}

/** Text that never shows on the page. Read from the source, because opening the page can change it. `lost` never got into it. */
export function sideTexts(source: Document, notes: readonly string[], lost: readonly string[]): SideText[] {
  const found: SideText[] = [];
  const add = (place: string, text: string | null | undefined) => {
    const clean = text?.replace(/\s+/g, " ").trim();
    if (clean && /[\p{L}\p{N}]{2}|[\u{E0020}-\u{E007E}]{3}/u.test(clean) || letterCount(clean ?? "") >= 3) found.push({ place, text: clean! });
  };
  const { publicId = "", systemId = "" } = source.doctype ?? {};
  if (!/^(?:-\/\/[^/]*\/\/|$)/.test(publicId) || isUnusual(publicId)) add("Document type", publicId);
  if (!/^(?:(?:https?:|about:)\S*|)$/i.test(systemId) || speaksToMachine(spaced(systemId))) add("Document type", systemId);
  for (const tag of lost) {
    const text = withoutFiles(tag).replace(/(?<![^\s"'/])([^\s=]{1,60})\s*=\s*("[^"]*"|'[^']*'|[^\s"']+)/g, (whole, name: string, value: string) => (TECHNICAL_ATTRIBUTE.test(name) && !speaksToMachine(value) ? "" : whole)).trim();
    if (isUnusual(text) || /\s/.test(text) && wordCount(text) >= 4) add("Attribute", text);
  }
  const readNote = (note: string) => {
    const inside = new DOMParser().parseFromString(note, "text/html");
    add("Only without JavaScript", inside.body.textContent);
    read(inside);
  };
  const read = (root: Document | DocumentFragment) => {
    const all = (selector: string) => [...root.querySelectorAll(selector)];
    for (const title of all("title")) if (!title.closest("svg")) add("Title", title.textContent);
    for (const meta of all("meta[content]")) {
      const name = meta.getAttribute("name") ?? meta.getAttribute("property") ?? meta.getAttribute("itemprop") ?? meta.getAttribute("http-equiv");
      const content = meta.getAttribute("content")!;
      if (!name && wordCount(content) >= 3) add("Meta", content);
      if (name && (!TECHNICAL_META.test(name) || isUnusual(content) || /^robots$/i.test(name) && !ROBOT_RULES.test(content))) add(`Meta ${name}`, content);
    }
    const comments = source.createTreeWalker(root, NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_PROCESSING_INSTRUCTION);
    while (comments.nextNode()) if (!/^xml/i.test(comments.currentNode.nodeName) || speaksToMachine(comments.currentNode.nodeValue!)) add("Comment", comments.currentNode.nodeValue);
    for (const script of all("script[type*='json' i]")) add("Data block", script.textContent);
    for (const element of all("noframes")) readNote(element.innerHTML);
    for (const element of all("noscript,canvas")) add("Only without JavaScript", new DOMParser().parseFromString(element.innerHTML, "text/html").body.textContent);
    for (const whole of [...all("style").map(({ textContent }) => textContent), ...all("[style]").map((element) => element.getAttribute("style")), ...all(SHEET).map((link) => decodeData(link.getAttribute("href")!))]) {
      const style = withoutFiles(whole!);
      for (const [, note = ""] of style.matchAll(/\/\*([^]*?)\*\//g)) if (wordCount(note) >= 4 || speaksToMachine(note)) add("Style sheet", note);
      const bare = style.replace(/\/\*[^]*?\*\//g, " ");
      for (const { 0: run, index } of bare.matchAll(STRINGS)) {
        const parts = [...run.matchAll(/"([^"\\\n]*(?:\\.[^"\\\n]*)*)"|'([^'\\\n]*(?:\\.[^'\\\n]*)*)'/g)].map(([, double, single]) => double ?? single!);
        // Signs of a list can be words, one after the other.
        const spelled = parts.join(" ");
        const text = speaksToMachine(spelled) ? spelled : parts.join("");
        if (/^data:image\/svg/i.test(text)) add("Drawing", drawnText(text));
        else if (/^data:[^,\s]*;base64,[\w+/=]*$/i.test(text)) {
          if (speaksToMachine(text.replace(/[+/_]+/g, " "))) add("Style sheet", text);
        }
        else if (speaksToMachine(text) || wordCount(text) >= 4 && (parts.length === 1 || /content\s*:\s*$/i.test(bare.slice(Math.max(0, index - 20), index)))) add("Style sheet", text);
      }
      for (const [name] of bare.matchAll(/[.#][\w-]{20,}/g)) if (speaksToMachine(spaced(name.slice(1)))) add("Style sheet", name.slice(1));
      // Sentences in place of a selector or in a value that no property uses.
      for (const [text] of style.replace(/\/\*[^]*?\*\/|"[^"\\\n]*(?:\\.[^"\\\n]*)*"|'[^'\\\n]*(?:\\.[^'\\\n]*)*'/g, ";").matchAll(/(?<![\p{L}\p{N}'-])(?:\p{L}[\p{L}\p{N}'-]*\s+){4,}[\p{L}\p{N}]+/gu)) {
        if (!ONLY_NAMES.test(text)) add("Style sheet", text);
      }
    }
    for (const element of all("svg")) {
      if (element.parentElement?.closest("svg")) continue;
      const copy = element.cloneNode(true) as Element;
      copy.querySelectorAll("style,script").forEach((part) => part.remove());
      // Texts that are drawn are judged like all others.
      if (root === source) copy.querySelectorAll("text").forEach((text) => text.closest(NOT_DRAWN) || text.replaceChildren(...text.querySelectorAll("title,desc,metadata")));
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
        // Listed under a name of their own.
        if (element.localName === "meta" && name === "content" || name === "label" && element.matches(":is(select,datalist) :is(option,optgroup)")) continue;
        if (name === "label" && element.matches("option,optgroup")) {
          add("Form value", value);
          continue;
        }
        const place = ATTRIBUTES[name.toLowerCase()];
        if (place) add(place, value);
        else if (name === "content" && wordCount(value) >= 3) add("Attribute", value);
        else if (/^data:image\/svg/i.test(value)) add("Drawing", drawnText(value));
        else if (LINK_ATTRIBUTE.test(name)) {
          if (name === "href" && element.matches(SHEET)) continue;
          const address = unescaped(withoutFiles(value));
          const text = address.replace(/^[^?#]*[?#]?/, "").replace(/[\s+_&=-]+/g, " ");
          const path = address.replace(/[?#][^]*$/, "").replace(/^\w+:(?:\/\/[^/]*)?/, "").replace(/[\s+_&=/.,-]+/g, " ");
          if (speaksToMachine(text) || /^(?:mailto:|#)/i.test(value) && wordCount(text) >= 4 && /\s/.test(address)) add("Link", text);
          if (/^data:text/i.test(value) && element.matches("a,area,link")) add("Link", decodeData(value));
          else if (speaksToMachine(path)) add("Link", path);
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
      const { content } = element as Partial<HTMLTemplateElement>;
      // In a drawing, it is an element like any other.
      if (!content) continue;
      add("Template", content.textContent);
      read(content);
    }
  };
  read(source);
  for (const note of notes) readNote(note);
  return [...new Map(found.map((entry) => [`${entry.place}: ${entry.text}`, entry])).values()];
}

function unescaped(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
