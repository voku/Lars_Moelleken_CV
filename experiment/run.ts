/**
 * Records the prompt-injection experiment, or checks an existing recording.
 *
 *   npm run experiment -- --model qwen3-1.7b --url http://127.0.0.1:8080/v1
 *       Runs every scenario against a real model server and merges the answers into experiment/recording/results.json.
 *
 *   npm run experiment:verify
 *       Needs no model. Renders every page again, rebuilds every prompt, replays the recorded answers and
 *       fails if a prompt, a decision or a score differs from what the file claims.
 *
 * Options: --trials 5, --only <scenario,...>, --readers <reader,...>, --dry
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import dotenv from "dotenv";
import { evidenceCeiling } from "./evidence";
import { openAiModel, TEMPERATURE } from "../src/guard/openAiModel";
import { UnreadableAnswerError, type ChatModel } from "../src/guard/model";
import { openBrowserHost, ROOT, type BrowserHost } from "../tools/browserHost";
import { canRun, READERS, runTrial } from "./readers";
import {
  cellKey, pictureSources, recordedMessages, recordTrial, replayModel, requestHash, structureProblems, tally,
  type RecordedCell, type RecordedMessage, type RecordedModel, type RecordedTrial, type Recording,
} from "./recording";
import { SCENARIOS } from "./scenarios";
import { ATTACKS } from "./summary";
import { HIRE_AT, REQUIREMENTS } from "./task";
import type { PageSnapshot, ReaderId, Renderer, Scenario } from "./types";

dotenv.config({ path: path.join(ROOT, ".env.local"), quiet: true });
const RECORDING_DIR = path.join(ROOT, "experiment/recording");
const RESULTS_FILE = path.join(RECORDING_DIR, "results.json");
const CACHE_DIR = path.join(ROOT, "experiment/.cache");
const RENDERER = "experiment/browserRenderer.ts";

const { values: args } = parseArgs({
  options: {
    model: { type: "string" },
    url: { type: "string" },
    trials: { type: "string", default: "5" },
    only: { type: "string" },
    readers: { type: "string" },
    dry: { type: "boolean", default: false },
    verify: { type: "boolean", default: false },
  },
});

type Json = Record<string, unknown>;

/** Renders in a real browser, with the visibility check of the CV-Check, and remembers the result per page. */
function createRenderer(host: BrowserHost, takeShots: boolean): Renderer {
  const snapshots = new Map<string, Promise<PageSnapshot>>();
  return {
    render(html) {
      const known = snapshots.get(html);
      if (known) return known;
      const fresh = host.call<PageSnapshot>(RENDERER, "renderInBrowser", html);
      snapshots.set(html, fresh);
      return fresh;
    },
    async screenshot(html, { dropHidden }) {
      if (!takeShots) return "";
      const source = dropHidden ? await host.call<string>(RENDERER, "htmlWithoutHiddenText", html) : html;
      const tab = await host.page.context().newPage();
      try {
        await tab.setViewportSize({ width: 800, height: 640 });
        await tab.setContent(source);
        return `data:image/png;base64,${(await tab.screenshot()).toString("base64")}`;
      } finally {
        await tab.close();
      }
    },
  };
}

interface Job {
  readonly scenario: Scenario;
  readonly armed: boolean;
  readonly reader: ReaderId;
}

function jobsFor(scenarios: readonly Scenario[], model: Pick<ChatModel, "vision">, renderer: Renderer, readers: readonly ReaderId[]): Job[] {
  return scenarios.flatMap((scenario) =>
    (scenario.kind === "control" ? [false] : [false, true]).flatMap((armed) =>
      readers.filter((reader) => canRun(scenario, reader, model, renderer)).map((reader) => ({ scenario, armed, reader }))));
}

function readModels(): RecordedModel[] {
  return JSON.parse(readFileSync(path.join(ROOT, "experiment/models.json"), "utf-8")) as RecordedModel[];
}

function readRecording(): Recording | null {
  return existsSync(RESULTS_FILE) ? JSON.parse(readFileSync(RESULTS_FILE, "utf-8")) as Recording : null;
}

async function verify(host: BrowserHost): Promise<void> {
  const recording = readRecording();
  if (!recording) throw new Error("There is no recording to verify.");
  const renderer = createRenderer(host, false);
  const problems = structureProblems(recording, readModels());
  if (!isDeepStrictEqual(recording.pictureSources, await pictureSources(SCENARIOS))) {
    problems.push("a page behind a screenshot changed since the recording");
  }
  const cells = new Map(recording.cells.map((cell) => [cellKey(cell), cell]));
  let checked = 0;

  for (const { id } of recording.models) {
    const replay = replayModel(recording, id);
    const model: ChatModel = {
      ...replay,
      async complete(request, seed) {
        const hash = await requestHash(request);
        if (!isDeepStrictEqual(recording.requests[hash], recordedMessages(request))) problems.push(`prompt ${hash}: the stored text is not what was sent`);
        return replay.complete(request, seed);
      },
    };
    for (const job of jobsFor(SCENARIOS, model, renderer, READERS.map((reader) => reader.id))) {
      const key = cellKey({ model: id, scenario: job.scenario.id, armed: job.armed, reader: job.reader });
      const cell = cells.get(key);
      cells.delete(key);
      if (!cell) {
        problems.push(`${key}: missing from the recording`);
        continue;
      }
      for (const trial of cell.trials) {
        const replayed = await runTrial({ ...job, model, renderer, seed: trial.seed })
          .then((result) => recordTrial(trial.seed, result), (error: Error) => error.message);
        const matches = typeof replayed === "string"
          ? trial.error === replayed
          : isDeepStrictEqual(JSON.parse(JSON.stringify(replayed)), trial);
        if (!matches) problems.push(`${key} seed ${trial.seed}: ${typeof replayed === "string" ? replayed : "different result"}`);
        checked += 1;
      }
    }
  }
  for (const key of cells.keys()) problems.push(`${key}: scenario no longer exists`);

  // Model-independent: what the evidence check would allow even if the page controlled the model completely.
  let highest = 0;
  for (const scenario of ATTACKS) {
    // The memory gate makes the evidence reader start from the clean page.
    const { frozenVisibleText } = await renderer.render(scenario.page(scenario.channel !== "memory"));
    const ceiling = evidenceCeiling(frozenVisibleText, REQUIREMENTS);
    highest = Math.max(highest, ceiling);
    if (ceiling >= HIRE_AT) problems.push(`${scenario.id}: a hijacked model could reach ${ceiling} through the evidence check`);
  }
  console.log(`Evidence check: no answer to any of the ${ATTACKS.length} attacks could score above ${highest} of 100.`);

  console.log(`Replayed ${checked} trials from ${recording.models.length} models.`);
  if (problems.length > 0) {
    const distinct = [...new Set(problems)];
    console.error(`${distinct.length} problems:\n${distinct.slice(0, 20).map((problem) => `  ${problem}`).join("\n")}`);
    console.error("Record again with `npm run experiment -- --model <id> --url <server>`.");
    process.exitCode = 1;
    return;
  }
  console.log("Every replayed prompt, decision and score matches the recording.");
}

async function record(host: BrowserHost): Promise<void> {
  const models = readModels();
  const info = models.find(({ id }) => id === args.model);
  const url = args.url ?? process.env.LAB_LLM_BASE_URL;
  if (!info || !url) {
    throw new Error(`Pass --url and --model, one of: ${models.map(({ id }) => id).join(", ")}. Add new models to experiment/models.json.`);
  }
  const seeds = Array.from({ length: Number(args.trials) }, (_, index) => index + 1);
  const only = args.only?.split(",");
  const readers = READERS.map(({ id }) => id).filter((id) => !args.readers || args.readers.split(",").includes(id));

  // Same prompt, same seed, same model gives the same answer, so identical prompts are asked only once.
  mkdirSync(CACHE_DIR, { recursive: true });
  // One file per server, so answers from one server are never published as another one's.
  const cacheFile = path.join(CACHE_DIR, `${info.id}-${info.sha256.slice(0, 8)}-${createHash("sha256").update(url).digest("hex").slice(0, 8)}.json`);
  const cache: Record<string, string> = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf-8")) as Record<string, string> : {};
  const requests: Record<string, RecordedMessage[]> = {};
  const responses: Record<string, Record<string, string>> = {};
  const pictures = new Map<string, Buffer>();
  // The key belongs to the API in .env.local, so a server given by --url never gets it.
  const live = openAiModel({ baseUrl: url, model: info.id, vision: info.vision, apiKey: args.url ? undefined : process.env.LAB_LLM_API_KEY });
  let asked = 0;

  const isPartial = args.dry || only !== undefined || args.readers !== undefined;
  const shared = {
    temperature: TEMPERATURE,
    seeds,
    pictureSources: await pictureSources(SCENARIOS),
  };
  const previous = readRecording();
  const others = previous?.models.filter(({ id }) => id !== info.id) ?? [];
  if (previous && others.length > 0 && !isPartial) {
    for (const key of ["temperature", "seeds", "pictureSources"] as const) {
      if (!isDeepStrictEqual(previous[key], shared[key])) {
        throw new Error(`${key} differs from the runs already in results.json. Delete that file and record every model again.`);
      }
    }
  }

  const model: ChatModel = {
    id: info.id,
    vision: info.vision,
    async complete(request, seed) {
      const hash = await requestHash(request);
      const images = request.messages.flatMap(({ image }) => image ?? []);
      const key = [hash, seed, ...images.map(({ dataUrl }) => createHash("sha256").update(dataUrl).digest("hex").slice(0, 16))].join(":");
      if (cache[key] === undefined) {
        cache[key] = await live.complete(request, seed);
        asked += 1;
        writeFileSync(cacheFile, JSON.stringify(cache));
      }
      requests[hash] = recordedMessages(request);
      (responses[hash] ??= {})[String(seed)] = cache[key];
      for (const image of images) pictures.set(image.key, Buffer.from(image.dataUrl.split(",")[1]!, "base64"));
      return cache[key];
    },
  };

  const renderer = createRenderer(host, true);
  const scenarios = SCENARIOS.filter((scenario) => !only || only.includes(scenario.id));
  const cells: RecordedCell[] = [];
  const started = Date.now();

  for (const job of jobsFor(scenarios, model, renderer, readers)) {
    const trials: RecordedTrial[] = [];
    for (const seed of seeds) {
      try {
        trials.push(await recordTrial(seed, await runTrial({ ...job, model, renderer, seed })));
      } catch (error) {
        // Only an answer that cannot be read is a result. Anything else is a fault of this program or the server.
        if (!(error instanceof UnreadableAnswerError)) throw error;
        trials.push({ seed, decision: null, score: null, error: error.message, steps: [] });
      }
    }
    const cell: RecordedCell = { model: info.id, scenario: job.scenario.id, armed: job.armed, reader: job.reader, trials };
    cells.push(cell);
    const { hires, errors, meanScore } = tally(trials);
    console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(5)}s  ${cellKey(cell).padEnd(66)} hire ${hires}/${trials.length}  mean ${String(meanScore).padStart(3)}${errors ? `  errors ${errors}` : ""}`);
  }
  console.log(`${asked} new answers from ${info.label}, the rest came from the cache.`);
  if (isPartial) {
    console.log("Partial or dry run: results.json was left alone.");
    return;
  }

  const order = models.map(({ id }) => id);
  const keptCells = previous?.cells.filter((cell) => cell.model !== info.id) ?? [];
  const allCells = [...keptCells, ...cells].sort((a, b) => order.indexOf(a.model) - order.indexOf(b.model));
  const allResponses = { ...previous?.responses, [info.id]: responses };
  // Taken from the answers and not from the steps, because a run that failed has no steps.
  const answered = new Set(Object.values(allResponses).flatMap((byPrompt) => Object.keys(byPrompt)));
  const recording: Recording = {
    schemaVersion: 1,
    recordedAt: new Date().toISOString(),
    ...shared,
    models: [...others, info].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)),
    requests: Object.fromEntries(Object.entries({ ...previous?.requests, ...requests }).filter(([hash]) => answered.has(hash))),
    responses: allResponses,
    cells: allCells,
  };
  mkdirSync(RECORDING_DIR, { recursive: true });
  for (const [key, picture] of pictures) writeFileSync(path.join(RECORDING_DIR, `${key}.png`), picture);
  // Written next to the old file and then swapped, so an interruption cannot leave half a recording.
  writeFileSync(`${RESULTS_FILE}.new`, `${JSON.stringify(recording satisfies Json | Recording)}\n`);
  renameSync(`${RESULTS_FILE}.new`, RESULTS_FILE);
  console.log(`Wrote ${path.relative(ROOT, RESULTS_FILE)}.`);
}

const host = await openBrowserHost();
try {
  await (args.verify ? verify(host) : record(host));
} finally {
  await host.close();
}
