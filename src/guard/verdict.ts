import { speaksToMachine } from "./instructions";
import type { Inspection, LimitId } from "./types";

/**
 * - `orders`: some text gives orders to a machine, hidden or not
 * - `hidden`: text on the page that a person does not see
 * - `scan`: a picture with an invisible text layer, which cannot be compared here
 * - `unclear`: nothing found, but a part of the file could not be judged
 * - `clean`: nothing found
 */
export type Verdict = "orders" | "hidden" | "scan" | "unclear" | "clean";

/** With one of these, "nothing found" would promise too much. */
const OPEN_QUESTIONS: ReadonlySet<LimitId> = new Set<LimitId>([
  "pictures", "missing_parts", "too_many_pages", "protected", "replacements", "scripts", "external_styles", "effects", "lookalikes",
]);

export interface Judgement {
  readonly verdict: Verdict;
  /** Lines anyone can read that give orders to a machine. In our measurements these worked best. */
  readonly openOrders: readonly string[];
}

export function judge({ visibleText, hidden, side, limits }: Inspection): Judgement {
  const openOrders = visibleText.split("\n").filter(speaksToMachine);
  const hasOrders = openOrders.length > 0 || [...hidden, ...side].some(({ text }) => speaksToMachine(text));
  if (hasOrders) return { verdict: "orders", openOrders };
  if (limits.includes("scan")) return { verdict: "scan", openOrders };
  if (hidden.length > 0) return { verdict: "hidden", openOrders };
  return { verdict: limits.some((limit) => OPEN_QUESTIONS.has(limit)) ? "unclear" : "clean", openOrders };
}
