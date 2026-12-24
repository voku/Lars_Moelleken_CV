import type { HiddenText } from "./types";

/** Letters without any visible shape, used to smuggle text past a reader. Joiners inside words of some scripts and emoji are fine. */
const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF0-\uFFFB\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]/gu;
const TAGS = /[\u{E0020}-\u{E007E}]+/gu;
const ZERO_WIDTH_RUN = /[\u200B-\u200F\u2060-\u2064\uFEFF]{8,}/gu;
const LOOKALIKE = /[\p{L}\p{M}]+/gu;

/** Removes invisible characters. Reports them if they spell something. */
export function stripInvisible(text: string): { readonly text: string; readonly hidden: readonly HiddenText[] } {
  const hidden: HiddenText[] = [];
  for (const [tags] of text.matchAll(TAGS)) {
    // Flags of regions such as Scotland use the same letters, always after a black flag.
    const spelled = String.fromCharCode(...[...tags].map((char) => char.codePointAt(0)! - 0xe0000));
    if (spelled.length > 6) hidden.push({ reason: "invisible_characters", text: spelled });
  }
  for (const [run] of text.matchAll(ZERO_WIDTH_RUN)) hidden.push({ reason: "invisible_characters", text: `${[...run].length} × U+200B…` });
  return { text: text.replace(INVISIBLE, ""), hidden };
}

/** True if a word mixes Latin with Cyrillic or Greek letters, which look alike and are different to a machine. */
export function hasLookalikes(text: string): boolean {
  return [...text.matchAll(LOOKALIKE)].some(([word]) => /\p{Script=Latin}/u.test(word) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(word.replace(/[µμΩπ]/g, "")));
}

const compact = (text: string): string => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Tells whether other text says nothing that the visible text does not say as well. */
export function shownIn(visibleText: string): (text: string) => boolean {
  const shown = compact(visibleText);
  return (text) => shown.includes(compact(text));
}
