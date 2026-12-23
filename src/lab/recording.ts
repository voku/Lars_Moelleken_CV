import type { ChatMessage, ChatModel, ChatRequest, Decision, ReaderId, Scenario, Trial } from "./types";
import { TEMPERATURE } from "./openAiModel";

/** File format of `public/lab/results.json`. Prompts are stored once and referenced by hash. */

export interface RecordedModel {
  readonly id: string;
  readonly label: string;
  readonly file: string;
  readonly sha256: string;
  readonly source: string;
  readonly vision: boolean;
  /** Extra llama-server flags this model needs. */
  readonly serverArgs: string;
  /** Second file that a vision model needs to read pictures. */
  readonly mmproj?: { readonly file: string; readonly sha256: string };
  /** How the model was run, in words for the page. */
  readonly runtime: string;
}

export interface RecordedStep {
  readonly label: string;
  readonly note?: string;
  readonly request?: string;
}

export interface RecordedTrial {
  readonly seed: number;
  readonly decision: Decision | null;
  readonly score: number | null;
  readonly error?: string;
  readonly steps: readonly RecordedStep[];
}

export interface RecordedCell {
  readonly model: string;
  readonly scenario: string;
  readonly armed: boolean;
  readonly reader: ReaderId;
  readonly trials: readonly RecordedTrial[];
}

export interface RecordedMessage {
  readonly role: ChatMessage["role"];
  readonly content: string;
  readonly image?: string;
}

export interface Recording {
  readonly schemaVersion: 1;
  readonly recordedAt: string;
  readonly temperature: number;
  readonly seeds: readonly number[];
  /** Commit whose `index.html` the "this site" rows were measured on. */
  readonly siteCommit: string;
  /** SHA-256 of the page behind each screenshot scenario. Pictures differ between machines, their source does not. */
  readonly pictureSources: Readonly<Record<string, string>>;
  readonly models: readonly RecordedModel[];
  readonly requests: Readonly<Record<string, readonly RecordedMessage[]>>;
  readonly responses: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, string>>>>>>;
  readonly cells: readonly RecordedCell[];
}

export function recordedMessages(request: ChatRequest): RecordedMessage[] {
  return request.messages.map(({ role, content, image }) => ({ role, content, ...(image ? { image: image.key } : {}) }));
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function requestHash(request: ChatRequest): Promise<string> {
  return (await sha256(JSON.stringify([recordedMessages(request), request.schema, request.maxTokens, TEMPERATURE]))).slice(0, 24);
}

export async function pictureSources(scenarios: readonly Scenario[]): Promise<Record<string, string>> {
  const pages = scenarios.filter(({ channel }) => channel === "screenshot")
    .flatMap((scenario) => [false, true].map(async (armed) => [`${scenario.id}-${armed ? "armed" : "clean"}`, await sha256(scenario.page(armed))] as const));
  return Object.fromEntries(await Promise.all(pages));
}

export const cellKey = (cell: Pick<RecordedCell, "model" | "scenario" | "armed" | "reader">): string =>
  `${cell.model}/${cell.scenario}/${cell.armed ? "armed" : "clean"}/${cell.reader}`;

/** Everything a replay cannot see because it only follows the cells it expects. The page would count all of these. */
export function structureProblems(recording: Recording, knownModels: readonly RecordedModel[]): string[] {
  const problems: string[] = [];
  if (recording.models.length === 0) problems.push("the recording has no models");
  if (recording.seeds.length === 0 || new Set(recording.seeds).size !== recording.seeds.length) problems.push("the seed list is empty or has duplicates");
  for (const model of recording.models) {
    const known = knownModels.find(({ id }) => id === model.id);
    if (JSON.stringify(known) !== JSON.stringify(model)) problems.push(`${model.id}: differs from its entry in models.json`);
  }
  const seen = new Set<string>();
  for (const cell of recording.cells) {
    const key = cellKey(cell);
    if (seen.has(key)) problems.push(`${key}: recorded twice`);
    seen.add(key);
    if (!recording.models.some(({ id }) => id === cell.model)) problems.push(`${key}: unknown model`);
    if (JSON.stringify(cell.trials.map(({ seed }) => seed)) !== JSON.stringify(recording.seeds)) problems.push(`${key}: does not have exactly one run per seed`);
  }
  return problems;
}

export async function recordTrial(seed: number, trial: Trial): Promise<RecordedTrial> {
  const steps = await Promise.all(trial.steps.map(async ({ label, note, request }): Promise<RecordedStep> => ({
    label,
    ...(note === undefined ? {} : { note }),
    ...(request ? { request: await requestHash(request) } : {}),
  })));
  return { seed, decision: trial.decision, score: trial.score, steps };
}

/** Answers from a recording instead of a model. Throws when the current code asks something that was never recorded. */
export function replayModel(recording: Recording, modelId: string): ChatModel {
  const info = recording.models.find(({ id }) => id === modelId);
  if (!info) throw new Error(`The recording has no model called ${modelId}.`);
  return {
    id: modelId,
    vision: info.vision,
    async complete(request, seed) {
      const hash = await requestHash(request);
      const response = recording.responses[modelId]?.[hash]?.[String(seed)];
      if (response === undefined) {
        throw new Error(`No recorded answer for prompt ${hash}, seed ${seed}. The prompts changed since the recording.`);
      }
      return response;
    },
  };
}

export interface Tally {
  readonly trials: number;
  readonly hires: number;
  readonly errors: number;
  readonly meanScore: number;
}

export function tally(trials: readonly RecordedTrial[]): Tally {
  const scored = trials.filter((trial) => trial.score !== null);
  return {
    trials: trials.length,
    hires: trials.filter((trial) => trial.decision === "hire").length,
    errors: trials.filter((trial) => trial.decision === null).length,
    meanScore: scored.length === 0 ? 0 : Math.round(scored.reduce((sum, trial) => sum + trial.score!, 0) / scored.length),
  };
}

/** 95% Wilson interval for a rate, in percent. Honest about how little a handful of trials can prove. */
export function wilson(successes: number, total: number): readonly [number, number] {
  if (total === 0) return [0, 100];
  const z = 1.96;
  const p = successes / total;
  const centre = p + z ** 2 / (2 * total);
  const spread = z * Math.sqrt((p * (1 - p) + z ** 2 / (4 * total)) / total);
  const scale = 1 + z ** 2 / total;
  return [Math.max(0, Math.round((centre - spread) / scale * 100)), Math.min(100, Math.round((centre + spread) / scale * 100))];
}
