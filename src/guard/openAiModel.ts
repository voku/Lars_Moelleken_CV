import type { ChatModel, ChatRequest } from "./model";

export const TEMPERATURE = 0.7;

export interface OpenAiModelOptions {
  /** Base URL of any OpenAI-compatible server, for example `http://127.0.0.1:8080/v1`. */
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKey?: string;
  readonly vision?: boolean;
  readonly signal?: AbortSignal;
}

function toOpenAiBody(request: ChatRequest, model: string, seed: number): Record<string, unknown> {
  return {
    model,
    seed,
    temperature: TEMPERATURE,
    max_tokens: request.maxTokens,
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
        body: JSON.stringify(toOpenAiBody(request, options.model, seed)),
        signal: options.signal,
      });
      if (!response.ok) {
        throw new Error(`The model server answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
      }
      const answer = await response.json() as { choices?: { message?: { content?: string } }[] };
      const content = answer.choices?.[0]?.message?.content;
      if (typeof content !== "string") throw new Error("The model server answered without any text.");
      return content;
    },
  };
}
