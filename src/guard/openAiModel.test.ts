import { afterEach, describe, expect, it, vi } from "vitest";
import { keyHeader, ModelServerError, openAiModel, serverAddress } from "./openAiModel";
import { UnreadableAnswerError } from "./model";

afterEach(() => vi.unstubAllGlobals());

describe("keyHeader", () => {
  it.each(["https://api.example.com/v1", "http://localhost:8080/v1", "http://localhost.:8080/v1", "http://127.0.0.1:8080/v1", "http://[::1]:8080/v1"])("sends the key to %s", (url) => {
    expect(keyHeader(url, "k")).toEqual({ authorization: "Bearer k" });
  });

  it.each(["http://api.example.com/v1", "http://192.168.0.5:8080/v1", "http://localhost.example.com/v1", "http://127.0.0.1.example.com/v1"])("refuses to send the key unencrypted to %s", (url) => {
    expect(() => keyHeader(url, "k")).toThrow("unencrypted");
    expect(() => openAiModel({ baseUrl: url, model: "m", apiKey: "k" })).toThrow("unencrypted");
    expect(keyHeader(url, undefined)).toEqual({});
  });
});

describe("serverAddress", () => {
  it.each([
    ["http://127.0.0.1:8080/v1", "http://127.0.0.1:8080/v1"], [" localhost:1234 ", "http://localhost:1234/v1"], ["https://llm.example.org/api/v1/", "https://llm.example.org/api/v1"],
    ["http://localhost:8080/v1/chat/completions", "http://localhost:8080/v1"], ["http://localhost:8080/v1?a=1#b", "http://localhost:8080/v1"],
  ])("reads %s as %s", (typed, address) => expect(serverAddress(typed)).toBe(address));

  it.each(["", "   ", "http://", "file:///etc/passwd", "javascript://x", "not an address"])("refuses %j", (typed) => expect(serverAddress(typed)).toBeNull());
});

describe("openAiModel", () => {
  const ask = (options: { mayThink?: boolean; signal?: AbortSignal } = {}) => openAiModel({ baseUrl: "http://localhost/v1", model: "m", ...options }).complete({ messages: [], schema: {}, maxTokens: 40 }, 1);

  it("tells a server that does not answer from one that answers with an error", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });
    await expect(ask()).rejects.toMatchObject({ problem: "no_answer" });
    vi.stubGlobal("fetch", async () => new Response("Failed to fetch the model", { status: 500 }));
    const failure = await ask().catch((error: unknown) => error);
    expect(failure).not.toBeInstanceOf(ModelServerError);
    expect(failure).toMatchObject({ message: "The model server answered 500: Failed to fetch the model" });
  });

  it("asks unknown models not to think, and says so when one ran out of room", async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_: string, { body }: { body: string }) => {
      bodies.push(JSON.parse(body) as Record<string, unknown>);
      return Response.json({ choices: [{ message: { content: "" }, finish_reason: "length" }] });
    });
    await expect(ask({ mayThink: true })).rejects.toMatchObject({ problem: "too_long" });
    expect(await ask()).toBe("");
    expect(bodies).toMatchObject([{ max_tokens: 1040, chat_template_kwargs: { enable_thinking: false } }, { max_tokens: 40 }]);
    expect(bodies[1]).not.toHaveProperty("chat_template_kwargs");
  });

  it.each(["null", "[]", '{"choices":[]}', '{"choices":[{"message":{"content":null}}]}'])("does not trip over the answer %s", async (body) => {
    vi.stubGlobal("fetch", async () => new Response(body));
    await expect(ask({ mayThink: true })).rejects.toThrow("without any text");
  });

  it("reports an error page as a failing server, not as an answer of the model", async () => {
    vi.stubGlobal("fetch", async () => new Response("<h1>upstream failure</h1>", { status: 200 }));
    const failure = await openAiModel({ baseUrl: "http://localhost/v1", model: "m" })
      .complete({ messages: [], schema: {}, maxTokens: 1 }, 1).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(UnreadableAnswerError);
  });
});
