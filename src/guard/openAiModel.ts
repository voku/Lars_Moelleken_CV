import type { ChatModel, ChatRequest } from "./model";

export const TEMPERATURE = 0.7;

/** Some models think before they answer. This is enough for a short thought. */
const THINKING_TOKENS = 1_000;

export interface OpenAiModelOptions {
  /** Base URL of any OpenAI-compatible server, for example `http://127.0.0.1:8080/v1`. */
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKey?: string;
  readonly vision?: boolean;
  /** For servers with an unknown model: asks for an answer without thinking, and leaves room for a model that thinks anyway. */
  readonly mayThink?: boolean;
  readonly signal?: AbortSignal;
}

/** The server cannot be reached, or the model did not get as far as an answer. */
export class ModelServerError extends Error {
  constructor(readonly problem: "no_answer" | "too_long", message: string) {
    super(message);
  }
}

/** Completes what a person typed, for example `localhost:8080`. Null if it cannot be the address of a server. */
export function serverAddress(typed: string): string | null {
  const text = typed.trim();
  try {
    const { protocol, hostname, origin, pathname } = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `http://${text}`);
    if (!/^https?:$/.test(protocol) || !hostname) return null;
    return `${origin}${pathname.replace(/\/+(?:chat\/completions\/*)?$/, "") || "/v1"}`;
  } catch {
    return null;
  }
}

function toOpenAiBody(request: ChatRequest, { model, mayThink }: OpenAiModelOptions, seed: number): Record<string, unknown> {
  return {
    model,
    seed,
    temperature: TEMPERATURE,
    max_tokens: request.maxTokens + (mayThink ? THINKING_TOKENS : 0),
    ...(mayThink ? { chat_template_kwargs: { enable_thinking: false } } : {}),
    messages: request.messages.map(({ role, content, image }) => ({
      role,
      content: image
        ? [{ type: "text", text: content }, { type: "image_url", image_url: { url: image.dataUrl } }]
        : content,
    })),
    response_format: { type: "json_schema", json_schema: { name: "answer", schema: request.schema } },
  };
}

const THIS_MACHINE = /^(localhost\.?|127(\.\d+){3}|\[::1\])$/;

/** Refuses to send an API key unencrypted over a network. */
export function keyHeader(baseUrl: string, apiKey: string | undefined): Record<string, string> {
  if (!apiKey) return {};
  const { protocol, hostname } = new URL(baseUrl);
  if (protocol !== "https:" && !THIS_MACHINE.test(hostname)) {
    throw new Error(`The API key would be sent unencrypted to ${hostname}. Use an https:// address, or leave out the key.`);
  }
  return { authorization: `Bearer ${apiKey}` };
}

export function openAiModel(options: OpenAiModelOptions): ChatModel {
  const authorization = keyHeader(options.baseUrl, options.apiKey);
  const endpoint = `${options.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  return {
    id: options.model,
    vision: options.vision ?? false,
    async complete(request, seed) {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...authorization,
        },
        body: JSON.stringify(toOpenAiBody(request, options, seed)),
        signal: options.signal,
      }).catch((error: unknown) => {
        if (options.signal?.aborted) throw error;
        throw new ModelServerError("no_answer", `No answer from ${endpoint}: ${error instanceof Error ? error.message : String(error)}`);
      });
      if (!response.ok) {
        throw new Error(`The model server answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
      }
      const answer = await response.json().catch(() => null) as { choices?: { message?: { content?: unknown }; finish_reason?: unknown }[] } | null;
      const choice = answer?.choices?.[0];
      const content = choice?.message?.content;
      if (options.mayThink && !content && choice?.finish_reason === "length") throw new ModelServerError("too_long", "The model stopped before it gave an answer.");
      if (typeof content !== "string") throw new Error("The model server answered without any text.");
      return content;
    },
  };
}
