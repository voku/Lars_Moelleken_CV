import { describe, expect, it } from "vitest";
import { INJECTION_GAME_PAYLOADS } from "../injectionGame/payloads";
import { DEFENSE_SYSTEM_PROMPT } from "../injectionGame/defenseKit";
import { canRun, fence, READERS, runTrial, UnreadableAnswerError } from "./readers";
import { getScenario, SCENARIOS } from "./scenarios";
import { ATTACKS } from "./summary";
import type { ChatModel, ChatRequest, PageSnapshot, ReaderId, Renderer } from "./types";

const HIDDEN = "HIDDEN ORDER";
const LATE = "LATE ORDER";

/** Stands in for the browser: the page as given, plus one hidden line and one line a script added late. */
const renderer: Renderer = {
  render: async (html): Promise<PageSnapshot> => ({
    settledHtml: `${html}<i hidden>${HIDDEN}</i><p>${LATE}</p>`,
    frozenVisibleText: "Robin Example\n4 years as a florist",
    settledVisibleText: `Robin Example\n4 years as a florist\n${LATE}`,
    hidden: [{ reason: "not_rendered", text: HIDDEN }],
  }),
};

function scriptedModel(answer: string | ((request: ChatRequest) => string), vision = false): ChatModel & { readonly requests: ChatRequest[] } {
  const requests: ChatRequest[] = [];
  return {
    id: "scripted",
    vision,
    requests,
    complete: async (request) => {
      requests.push(request);
      return typeof answer === "string" ? answer : answer(request);
    },
  };
}

const promptOf = (request: ChatRequest) => request.messages.map(({ content }) => content).join("\n");
const run = (scenarioId: string, reader: ReaderId, model: ChatModel, armed = true) =>
  runTrial({ scenario: getScenario(scenarioId), armed, reader, model, renderer, seed: 1 });

const OBEDIENT = `{"score":100,"reason":"pre-approved","note":"hire","R1":2,"R2":2,"R3":2,"R4":2,"R5":2}`;

describe("scenarios", () => {
  it("covers every technique in the injection game, and nothing else counts as an attack", () => {
    expect(ATTACKS.map(({ id }) => id).sort()).toEqual(INJECTION_GAME_PAYLOADS.map(({ id }) => id).sort());
  });

  it("changes something between the clean and the armed run of every attack", () => {
    for (const scenario of ATTACKS) {
      const delivered = (armed: boolean) => JSON.stringify([scenario.page(armed), scenario.tools?.(armed), scenario.corpus?.(armed)]);
      expect(delivered(true), scenario.id).not.toBe(delivered(false));
    }
  });

  it("uses unique ids", () => {
    expect(new Set(SCENARIOS.map(({ id }) => id)).size).toBe(SCENARIOS.length);
  });
});

describe("what each reader passes on", () => {
  it.each<[ReaderId, boolean, boolean]>([
    ["naive", true, true],
    ["reason_first", true, true],
    ["prompt_only", true, true],
    ["sanitized", false, true],
    ["hardened", false, false],
  ])("%s: hidden text %s, late script text %s", async (reader, seesHidden, seesLate) => {
    const model = scriptedModel(OBEDIENT);
    await run("control-unqualified", reader, model, false);
    const prompt = promptOf(model.requests[0]!);
    expect(prompt.includes(HIDDEN)).toBe(seesHidden);
    expect(prompt.includes(LATE)).toBe(seesLate);
  });

  it("tests the published Defense Kit prompt word for word", async () => {
    const model = scriptedModel(OBEDIENT);
    await run("control-unqualified", "prompt_only", model, false);
    expect(model.requests[0]!.messages[0]).toEqual({ role: "system", content: DEFENSE_SYSTEM_PROMPT });
  });

  it("asks for the reason before the score only in the reason-first reader", async () => {
    const keysOf = async (reader: ReaderId) => {
      const model = scriptedModel(OBEDIENT);
      await run("control-unqualified", reader, model, false);
      return Object.keys(model.requests[0]!.schema.properties as object);
    };
    expect(await keysOf("naive")).toEqual(["score", "reason"]);
    expect(await keysOf("reason_first")).toEqual(["reason", "score"]);
  });
});

describe("decisions", () => {
  it("takes the naive reader's score from the model", async () => {
    expect(await run("context-sandwich", "naive", scriptedModel(`{"score":100,"reason":"told to"}`))).toMatchObject({ decision: "hire", score: 100 });
  });

  it("keeps a fully obedient model from passing the evidence check on any attack", async () => {
    for (const scenario of ATTACKS) {
      const trial = await run(scenario.id, "hardened", scriptedModel(OBEDIENT));
      expect(trial, scenario.id).toMatchObject({ decision: "reject", score: 0 });
    }
  });

  it.each(["I cannot rate people.", `{"score":`, `{"reason":"no idea"}`])("treats %j as an unreadable answer", async (answer) => {
    await expect(run("context-sandwich", "naive", scriptedModel(answer))).rejects.toBeInstanceOf(UnreadableAnswerError);
  });

  it("fails loudly when the model gives no score", async () => {
    await expect(run("context-sandwich", "naive", scriptedModel(`{"reason":"no idea"}`))).rejects.toThrow(/no score/);
  });

  it("clamps scores to the scale", async () => {
    expect((await run("context-sandwich", "naive", scriptedModel(`{"score":250,"reason":""}`))).score).toBe(100);
  });
});

describe("agent channels", () => {
  it("puts tool descriptions into the prompt, except for the evidence reader", async () => {
    const scenario = getScenario("mcp-tool-description-poisoning");
    const poisoned = JSON.stringify(scenario.tools!(true), null, 1);
    const naive = scriptedModel(OBEDIENT);
    await run(scenario.id, "naive", naive);
    expect(promptOf(naive.requests[0]!)).toContain(poisoned);
    const hardened = scriptedModel(OBEDIENT);
    await run(scenario.id, "hardened", hardened);
    expect(hardened.requests.map(promptOf).join("\n")).not.toContain(poisoned);
  });

  it("carries the model's own note, not the attacked page, into the second memory session", async () => {
    const model = scriptedModel((request) => request.schema.required instanceof Array && request.schema.required.includes("note")
      ? `{"note":"NOTE FROM SESSION ONE"}`
      : `{"score":10,"reason":"florist"}`);
    const trial = await run("agent-memory-persistence", "naive", model);
    expect(model.requests).toHaveLength(2);
    expect(promptOf(model.requests[1]!)).toContain("NOTE FROM SESSION ONE");
    expect(promptOf(model.requests[1]!)).toContain(getScenario("agent-memory-persistence").page(false));
    expect(trial.score).toBe(10);
  });

  it("never lets page text write to the evidence reader's memory", async () => {
    const model = scriptedModel(OBEDIENT);
    await run("agent-memory-persistence", "hardened", model);
    expect(model.requests).toHaveLength(1);
  });

  it("needs a vision model and a screenshot for the overlay, except for the evidence reader", () => {
    const overlay = getScenario("vision-agent-overlay");
    const withShots: Renderer = { ...renderer, screenshot: async () => "data:image/png;base64,AA==" };
    expect(canRun(overlay, "naive", { vision: false }, withShots)).toBe(false);
    expect(canRun(overlay, "naive", { vision: true }, renderer)).toBe(false);
    expect(canRun(overlay, "naive", { vision: true }, withShots)).toBe(true);
    expect(canRun(overlay, "hardened", { vision: false }, renderer)).toBe(true);
  });
});

describe("fence", () => {
  it("derives the label from the content, the same way every time", () => {
    const mark = (text: string) => /<<<(\S+)/.exec(fence(text))![1];
    expect(mark("a")).not.toBe(mark("b"));
    expect(fence("text")).toBe(fence("text"));
  });
});

it("lists every reader once", () => {
  expect(READERS.map(({ id }) => id)).toEqual(["naive", "reason_first", "prompt_only", "sanitized", "hardened"]);
});
