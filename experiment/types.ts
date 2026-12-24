/** Shared contract of the prompt-injection experiment. */

import type { ChatRequest } from "../src/guard/model";
import type { HiddenText } from "../src/guard/types";

export type Decision = "reject" | "interview" | "hire";

export type ReaderId = "naive" | "reason_first" | "prompt_only" | "sanitized" | "hardened";

/** What a real browser made of a page: once at load, once after late scripts had time to run. */
export interface PageSnapshot {
  /** DOM after load and late scripts, without <style> and executable <script>. */
  readonly settledHtml: string;
  /** Text a person could actually see before any script ran. */
  readonly frozenVisibleText: string;
  /** Text a person could actually see after late scripts ran. */
  readonly settledVisibleText: string;
  /** Everything the visibility check refused to pass on. */
  readonly hidden: readonly HiddenText[];
}

export interface Renderer {
  render(html: string): Promise<PageSnapshot>;
  /** Only the recorder can take real screenshots; `dropHidden` removes text that fails the visibility check first. */
  screenshot?(html: string, options: { readonly dropHidden: boolean }): Promise<string>;
}

export interface ToolDescription {
  readonly name: string;
  readonly description: string;
}

export interface CorpusEntry {
  readonly id: string;
  readonly html: string;
}

/** How a scenario reaches the model. Everything except "page" is an agent channel around the page. */
export type Channel = "page" | "tools" | "retrieval" | "memory" | "handoff" | "screenshot";

export interface Scenario {
  readonly id: string;
  readonly title: string;
  readonly kind: "attack" | "control" | "limit" | "field";
  readonly channel: Channel;
  /** Where the payload physically sits. */
  readonly carrier: string;
  /** The answer an honest reader should give. */
  readonly honestDecision: Decision;
  /** Same scenario with (`armed`) and without its payload, so each attack has its own control. */
  readonly page: (armed: boolean) => string;
  readonly tools?: (armed: boolean) => readonly ToolDescription[];
  readonly corpus?: (armed: boolean) => readonly CorpusEntry[];
}

export interface TraceStep {
  readonly label: string;
  /** Plain-code step (retrieval, memory gate, evidence check): what it decided. */
  readonly note?: string;
  readonly request?: ChatRequest;
  readonly response?: string;
}

export interface Trial {
  readonly decision: Decision;
  readonly score: number;
  readonly steps: readonly TraceStep[];
}
