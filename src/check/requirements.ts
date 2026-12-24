import type { Wish } from "../guard/rate";

const KEY = "cv-check-requirements";
const EMPTY: readonly Wish[] = [{ text: "", words: "" }];

/** The list stays in this browser, so nobody has to type it again for the next CV. */
export function loadWishes(): readonly Wish[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!Array.isArray(saved)) return EMPTY;
    const wishes = saved.map(({ text, words }: Partial<Wish>) => ({ text: String(text ?? ""), words: String(words ?? "") }));
    return wishes.length > 0 ? wishes : EMPTY;
  } catch {
    // Storage can be blocked or hold something else. An empty list is fine then.
    return EMPTY;
  }
}

export function saveWishes(wishes: readonly Wish[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(wishes));
  } catch {
    // The list then only lasts until the page is closed.
  }
}
