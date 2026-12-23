import { afterEach, describe, expect, it, vi } from "vitest";
import { keyHeader, openAiModel } from "./openAiModel";
import { UnreadableAnswerError } from "./readers";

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

describe("openAiModel", () => {
  it("reports an error page as a failing server, not as an answer of the model", async () => {
    vi.stubGlobal("fetch", async () => new Response("<h1>upstream failure</h1>", { status: 200 }));
    const failure = await openAiModel({ baseUrl: "http://localhost/v1", model: "m" })
      .complete({ messages: [], schema: {}, maxTokens: 1 }, 1).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(UnreadableAnswerError);
  });
});
