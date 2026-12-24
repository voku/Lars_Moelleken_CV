import type { HiddenText } from "./types";

/** Flags of regions such as Scotland. They are the only place where these invisible letters belong. */
const FLAG = String.raw`\u{1F3F4}[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]{1,6}\u{E007F}`;
const TAGS = new RegExp(`${FLAG}|([\\u{E0000}-\\u{E007F}]+)`, "gu");
/** Bytes can be coded as a row of signs that normally choose the look of one letter before them. */
const SELECTORS = /(?<=[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]|[^\p{Script=Han}])[\u{E0100}-\u{E01EF}]+|(?<=[\uFE00-\uFE0F])[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]+/gu;
/** Joiners belong between letters of some scripts and inside emoji. */
const JOINERS = /(?<!\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F|(?!\p{Script=Latin})[\p{L}\p{M}])[\u200C\u200D]+/gu;
/** Letters without any visible shape, used to smuggle text past a reader. */
const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF0-\uFFFB\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0080}-\u{E0FFF}]/gu;
const ZERO_WIDTH = /[\u200B-\u200F\u2060-\u2064\uFEFF]/gu;
const ZERO_WIDTH_RUN = /[\u200B-\u200F\u2060-\u2064\uFEFF]{8,}/u;
/** More than this over a whole text, of more than one kind, is a code. Web pages leave a few single ones behind. */
const MANY_ZERO_WIDTH = 40;
/** They make a line look different from what it says. */
const TURNED = /[\u202D\u202E]/gu;
/** Can move the cursor of a terminal and wipe out lines there. */
const CONTROL = /[\u0000-\u0008\u000E-\u001F\u007F-\u009F]/gu;
const LOOKALIKE = /[\p{L}\p{M}]+/gu;

function bytesOf(selectors: string): string {
  const bytes = [...selectors].map((char) => char.codePointAt(0)!).map((code) => (code >= 0xe0100 ? code - 0xe0100 + 16 : code - 0xfe00));
  return new TextDecoder().decode(Uint8Array.from(bytes)).replace(CONTROL, "").replace(/\uFFFD/g, "");
}

/** Removes invisible characters. Reports them if they can carry a message. */
export function stripInvisible(text: string): { readonly text: string; readonly hidden: readonly HiddenText[] } {
  const hidden: HiddenText[] = [];
  const report = (found: string) => hidden.push({ reason: "invisible_characters", text: found });

  let spelled = "";
  const withoutTags = text.replace(TAGS, (match, tags: string | undefined) => {
    if (!tags) return match;
    spelled += [...tags].map((char) => String.fromCharCode(char.codePointAt(0)! - 0xe0000)).join("").replace(CONTROL, "");
    return "";
  });
  if (spelled.trim()) report(spelled);

  const selectors = [...withoutTags.matchAll(SELECTORS)].map(([match]) => match).join("");
  if (selectors) report(bytesOf(selectors).trim() || `${[...selectors].length} × U+FE00…`);

  const zeroWidth = withoutTags.match(ZERO_WIDTH) ?? [];
  if (ZERO_WIDTH_RUN.test(withoutTags) || zeroWidth.length >= MANY_ZERO_WIDTH && new Set(zeroWidth).size > 1) report(`${zeroWidth.length} × U+200B…`);
  const turned = withoutTags.match(TURNED) ?? [];
  if (turned.length > 0) report(`${turned.length} × U+202E`);
  const escapes = withoutTags.match(/[\u0008\u001B\u009B]/g) ?? [];
  if (escapes.length > 0) report(`${escapes.length} × U+001B`);

  return {
    text: withoutTags.replace(SELECTORS, "").replace(JOINERS, "").replace(/\f/g, "\n").replace(CONTROL, "").replace(INVISIBLE, ""),
    hidden,
  };
}

/** True if a word mixes Latin with Cyrillic or Greek letters, which look alike and are different to a machine. */
export function hasLookalikes(text: string): boolean {
  return [...text.matchAll(LOOKALIKE)].some(([word]) => /\p{Script=Latin}/u.test(word) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(word.replace(/[µμΩπ]/g, "")));
}

export const letterCount = (text: string): number => (text.match(/[\p{L}\p{N}]/gu) ?? []).length;

const compact = (text: string): string => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Tells whether other text says nothing that the visible text does not say as well. */
export function shownIn(visibleText: string): (text: string) => boolean {
  const shown = compact(visibleText);
  return (text) => shown.includes(compact(text)) && stripInvisible(text).hidden.length === 0;
}
