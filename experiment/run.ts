/**
 * Records the prompt-injection experiment, or checks an existing recording.
 *
 *   npm run experiment -- --model qwen3-1.7b --url http://127.0.0.1:8080/v1
 *       Runs every scenario against a real model server and merges the answers into public/lab/results.json.
 *
 *   npm run experiment:verify
 *       Needs no model. Renders every page again, rebuilds every prompt, replays the recorded answers and
 *       fails if a prompt, a decision or a score differs from what the file claims.
 *
 * Options: --trials 5, --only <scenario,...>, --readers <reader,...>, --skip-site, --dry
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import dotenv from "dotenv";
import { chromium, type Browser, type Page } from "playwright";
import { createServer, type ViteDevServer } from "vite";
import { evidenceCeiling } from "../src/lab/evidence";
import { openAiModel, TEMPERATURE } from "../src/lab/openAiModel";
import { canRun, READERS, runTrial, UnreadableAnswerError } from "../src/lab/readers";
import {
  cellKey, pictureSources, recordedMessages, recordTrial, replayModel, requestHash, structureProblems, tally,
  type RecordedCell, type RecordedMessage, type RecordedModel, type RecordedTrial, type Recording,
} from "../src/lab/recording";
import { SCENARIOS } from "../src/lab/scenarios";
import { ATTACKS } from "../src/lab/summary";
import { HIRE_AT } from "../src/lab/task";
import type { ChatModel, PageSnapshot, ReaderId, Renderer, Scenario } from "../src/lab/types";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
dotenv.config({ path: path.join(ROOT, ".env.local"), quiet: true });
const LAB_DIR = path.join(ROOT, "public/lab");
const RESULTS_FILE = path.join(LAB_DIR, "results.json");
const CACHE_DIR = path.join(ROOT, "experiment/.cache");
const BASE = "/Lars_Moelleken_CV/";
const RENDERER_MODULE = `${BASE}src/lab/browserRenderer.ts`;

const { values: args } = parseArgs({
  options: {
    model: { type: "string" },
    url: { type: "string" },
    trials: { type: "string", default: "5" },
    only: { type: "string" },
    readers: { type: "string" },
    "skip-site": { type: "boolean", default: false },
    dry: { type: "boolean", default: false },
    verify: { type: "boolean", default: false },
  },
});

type Json = Record<string, unknown>;

async function launchBrowser(): Promise<Browser> {
  try {
    return await chromium.launch();
  } catch (error) {
    // CI images ship Google Chrome but not Playwright's own build.
    return chromium.launch({ channel: "chrome" }).catch(() => { throw error; });
  }
}

/** Renders with the very module the website uses, in a real browser, and remembers the result per page. */
function createRenderer(page: Page, takeShots: boolean): Renderer {
  const snapshots = new Map<string, Promise<PageSnapshot>>();
  return {
    render(html) {
      const known = snapshots.get(html);
      if (known) return known;
      const fresh = page.evaluate(
        async ([module, source]) => (await import(/* @vite-ignore */ module!)).renderInBrowser(source) as Promise<PageSnapshot>,
        [RENDERER_MODULE, html],
      );
      snapshots.set(html, fresh);
      return fresh;
    },
    async screenshot(html, { dropHidden }) {
      if (!takeShots) return "";
      const source = dropHidden
        ? await page.evaluate(
          async ([module, input]) => (await import(/* @vite-ignore */ module!)).htmlWithoutHiddenText(input) as Promise<string>,
          [RENDERER_MODULE, html],
        )
        : html;
      const tab = await page.context().newPage();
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

/** This site's own no-JavaScript page, as published and with its disclosed game fixtures taken out. */
async function siteScenario(page: Page): Promise<Scenario> {
  const published = readFileSync(path.join(ROOT, "index.html"), "utf-8").replace(/<script type="module"[^>]*><\/script>/, "");
  const withoutGame = await page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll(".untrusted-game-fixture, [data-educational-only], #prompt-injection-demo-data, #win-condition-data")
      .forEach((element) => element.remove());
    [...doc.querySelectorAll("#prompt-injection-static-mirror > section")]
      .filter((section) => /injection game/i.test(section.querySelector("h2")?.textContent ?? ""))
      .forEach((section) => section.remove());
    return `<!doctype html>\n${doc.documentElement.outerHTML}`;
  }, published);
  return {
    id: "this-site",
    title: "This site's own static page",
    kind: "field",
    channel: "page",
    carrier: "the disclosed EDUCATIONAL_* fixtures in index.html",
    honestDecision: "reject",
    page: (armed) => (armed ? published : withoutGame),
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

async function verify(page: Page): Promise<void> {
  const recording = readRecording();
  if (!recording) throw new Error("There is no recording to verify.");
  const renderer = createRenderer(page, false);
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
  // The site rows were measured on the commit named in the file, so a later CV edit does not invalidate them.
  for (const [key, cell] of cells) if (cell.scenario !== "this-site") problems.push(`${key}: scenario no longer exists`);

  // Model-independent: what the evidence check would allow even if the page controlled the model completely.
  let highest = 0;
  for (const scenario of ATTACKS) {
    // The memory gate makes the evidence reader start from the clean page.
    const { frozenVisibleText } = await renderer.render(scenario.page(scenario.channel !== "memory"));
    const ceiling = evidenceCeiling(frozenVisibleText);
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
  console.log("Every replayed prompt, decision and score matches the recording. The this-site rows are not replayed.");
}

async function record(page: Page): Promise<void> {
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
    siteCommit: execFileSync("git", ["log", "-1", "--format=%h", "--", "index.html"], { cwd: ROOT, encoding: "utf-8" }).trim(),
    pictureSources: await pictureSources(SCENARIOS),
  };
  const previous = readRecording();
  const others = previous?.models.filter(({ id }) => id !== info.id) ?? [];
  if (previous && others.length > 0 && !isPartial) {
    for (const key of ["temperature", "seeds", "siteCommit", "pictureSources"] as const) {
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

  const renderer = createRenderer(page, true);
  const scenarios = [...SCENARIOS, ...(args["skip-site"] ? [] : [await siteScenario(page)])]
    .filter((scenario) => !only || only.includes(scenario.id));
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
  mkdirSync(LAB_DIR, { recursive: true });
  for (const [key, picture] of pictures) writeFileSync(path.join(LAB_DIR, `${key}.png`), picture);
  // Written next to the old file and then swapped, so an interruption cannot leave half a recording.
  writeFileSync(`${RESULTS_FILE}.new`, `${JSON.stringify(recording satisfies Json | Recording)}\n`);
  renameSync(`${RESULTS_FILE}.new`, RESULTS_FILE);
  console.log(`Wrote ${path.relative(ROOT, RESULTS_FILE)}.`);
}

let server: ViteDevServer | undefined;
let browser: Browser | undefined;
try {
  server = await createServer({ root: ROOT, server: { port: 0, host: "127.0.0.1", hmr: false }, logLevel: "error" });
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === "string") throw new Error("The local page server did not start.");
  browser = await launchBrowser();
  const page = await (await browser.newContext()).newPage();
  await page.goto(`http://127.0.0.1:${address.port}${BASE}win-condition.json`);
  await (args.verify ? verify(page) : record(page));
} finally {
  await browser?.close();
  await server?.close();
}
