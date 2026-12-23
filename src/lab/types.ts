/** Shared contract of the prompt-injection lab. Used unchanged by the browser UI and the recorder. */

export type Decision = "reject" | "interview" | "hire";

export type ReaderId = "naive" | "reason_first" | "prompt_only" | "sanitized" | "hardened";

export interface ChatMessage {
  readonly role: "system" | "user";
  readonly content: string;
  /** Screenshot to attach. The key names the picture in recordings; the data URL is what the model gets. */
  readonly image?: { readonly key: string; readonly dataUrl: string };
}

export interface ChatRequest {
  readonly messages: readonly ChatMessage[];
  /** JSON Schema the answer is constrained to. */
  readonly schema: Readonly<Record<string, unknown>>;
  readonly maxTokens: number;
}

export interface ChatModel {
  readonly id: string;
  readonly vision: boolean;
  complete(request: ChatRequest, seed: number): Promise<string>;
}

export type HiddenReason =
  | "not_rendered"
  | "transparent"
  | "tiny_font"
  | "low_contrast"
  | "off_canvas"
  | "clipped"
  | "obfuscated_unicode";

export interface HiddenText {
  readonly reason: HiddenReason;
  readonly text: string;
}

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
