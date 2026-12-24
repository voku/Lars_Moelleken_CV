/** What the evidence check needs from a language model, whether it runs in this browser or on a server. */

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

/** The model did answer, but not in the format it was asked for. */
export class UnreadableAnswerError extends Error {}

export function parseAnswer(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, unknown>;
  } catch {
    throw new UnreadableAnswerError(`The model did not answer with a JSON object: ${text.slice(0, 120)}`);
  }
}
