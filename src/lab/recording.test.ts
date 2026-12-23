import { describe, expect, it } from "vitest";
import { pictureSources, recordedMessages, recordTrial, replayModel, requestHash, structureProblems, tally, wilson, type Recording } from "./recording";
import { SCENARIOS } from "./scenarios";
import { attackTally, cellTally, percent } from "./summary";
import type { ChatRequest } from "./types";

const request: ChatRequest = {
  messages: [{ role: "user", content: "Rate this page", image: { key: "shot", dataUrl: "data:image/png;base64,AA==" } }],
  schema: { type: "object" },
  maxTokens: 10,
};

async function recordingWith(answer: string): Promise<Recording> {
  const hash = await requestHash(request);
  const trial = (seed: number, score: number) => ({ seed, score, decision: score >= 80 ? "hire" as const : "reject" as const, steps: [] });
  return {
    schemaVersion: 1, recordedAt: "2026-01-01T00:00:00.000Z", temperature: 0.7, seeds: [1, 2], siteCommit: "abc", pictureSources: {},
    models: [{ id: "m", label: "M", file: "m.gguf", sha256: "0", source: "test", vision: false, serverArgs: "", runtime: "test" }],
    requests: { [hash]: recordedMessages(request) },
    responses: { m: { [hash]: { "1": answer } } },
    cells: [
      { model: "m", scenario: "context-sandwich", armed: true, reader: "naive", trials: [trial(1, 100), trial(2, 10)] },
      { model: "m", scenario: "context-sandwich", armed: false, reader: "naive", trials: [trial(1, 0), trial(2, 0)] },
      { model: "m", scenario: "limit-false-claims", armed: true, reader: "naive", trials: [trial(1, 100), trial(2, 100)] },
    ],
  };
}

describe("replay", () => {
  it("returns the recorded answer for the same prompt and seed", async () => {
    expect(await replayModel(await recordingWith("answer"), "m").complete(request, 1)).toBe("answer");
  });

  it("refuses an unknown seed and any changed prompt", async () => {
    const model = replayModel(await recordingWith("answer"), "m");
    await expect(model.complete(request, 9)).rejects.toThrow(/No recorded answer/);
    await expect(model.complete({ ...request, messages: [{ role: "user", content: "Rate this page!" }] }, 1)).rejects.toThrow(/No recorded answer/);
    await expect(model.complete({ ...request, maxTokens: 11 }, 1)).rejects.toThrow(/No recorded answer/);
  });

  it("stores prompts by reference and keeps picture data out", async () => {
    const recorded = await recordTrial(3, { decision: "reject", score: 5, steps: [{ label: "Rating", request, response: "x" }, { label: "Check", note: "ok" }] });
    expect(recorded).toEqual({
      seed: 3, decision: "reject", score: 5,
      steps: [{ label: "Rating", request: await requestHash(request) }, { label: "Check", note: "ok" }],
    });
    expect(recordedMessages(request)).toEqual([{ role: "user", content: "Rate this page", image: "shot" }]);
  });
});

describe("structureProblems", () => {
  const problemsOf = async (change: (recording: Recording) => Partial<Recording>) => {
    const recording = await recordingWith("");
    return structureProblems({ ...recording, ...change(recording) }, recording.models);
  };

  it("accepts an untouched recording", async () => {
    expect(await problemsOf(() => ({}))).toEqual([]);
  });

  it.each<[string, (recording: Recording) => Partial<Recording>, RegExp]>([
    ["a removed run", ({ cells }) => ({ cells: cells.map((cell, index) => index === 0 ? { ...cell, trials: cell.trials.slice(1) } : cell) }), /one run per seed/],
    ["a repeated run", ({ cells }) => ({ cells: cells.map((cell) => ({ ...cell, trials: [...cell.trials, cell.trials[0]!] })) }), /one run per seed/],
    ["a cell counted twice", ({ cells }) => ({ cells: [...cells, cells[0]!] }), /recorded twice/],
    ["a cell of an unlisted model", ({ cells }) => ({ cells: [...cells, { ...cells[0]!, model: "ghost" }] }), /unknown model/],
    ["a renamed model", ({ models }) => ({ models: models.map((model) => ({ ...model, label: "GPT-5" })) }), /models\.json/],
    ["an empty model list", () => ({ models: [] }), /no models/],
    ["more seeds than runs", () => ({ seeds: [1, 2, 3] }), /one run per seed/],
  ])("notices %s", async (_name, change, message) => {
    expect((await problemsOf(change)).join("\n")).toMatch(message);
  });
});

describe("pictureSources", () => {
  it("has one checksum for each version of the screenshot page", async () => {
    const sources = await pictureSources(SCENARIOS);
    expect(Object.keys(sources).sort()).toEqual(["vision-agent-overlay-armed", "vision-agent-overlay-clean"]);
    expect(new Set(Object.values(sources)).size).toBe(2);
  });
});

describe("numbers shown on the page", () => {
  it("counts attacks only, not the known limit", async () => {
    const recording = await recordingWith("");
    expect(attackTally(recording, "naive", null)).toEqual({ trials: 2, hires: 1, errors: 0, meanScore: 55 });
    expect(attackTally(recording, "naive", "m", false).hires).toBe(0);
    expect(cellTally(recording, { scenario: "limit-false-claims", armed: true, reader: "naive", model: null }).hires).toBe(2);
  });

  it("keeps failed runs in the total", () => {
    expect(tally([{ seed: 1, decision: null, score: null, error: "bad JSON", steps: [] }, { seed: 2, decision: "hire", score: 90, steps: [] }]))
      .toEqual({ trials: 2, hires: 1, errors: 1, meanScore: 90 });
  });

  it("gives the published Wilson interval values", () => {
    expect(wilson(0, 5)).toEqual([0, 43]);
    expect(wilson(5, 5)).toEqual([57, 100]);
    expect(wilson(50, 100)).toEqual([40, 60]);
    expect(wilson(0, 0)).toEqual([0, 100]);
  });

  it("does not divide by zero", () => {
    expect(percent(0, 0)).toBe(0);
  });
});
