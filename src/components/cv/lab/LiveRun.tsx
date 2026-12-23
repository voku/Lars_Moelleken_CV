import { useEffect, useRef, useState } from "react";
import { BROWSER_MODEL, browserModel, hasWebGpu } from "../../../lab/browserModel";
import { renderInBrowser } from "../../../lab/browserRenderer";
import { openAiModel } from "../../../lab/openAiModel";
import { READERS, runTrial } from "../../../lab/readers";
import { getScenario } from "../../../lab/scenarios";
import type { ChatModel, ReaderId, Renderer, Trial } from "../../../lab/types";
import { TranscriptView, type TranscriptProps } from "./TranscriptView";

interface LiveRunProps {
  readonly scenarioId: string;
  readonly reader: ReaderId;
  readonly onFinished: (scenarioId: string) => void;
}

type EngineId = "browser" | "server";

const OWN_TEXT_HOST = "control-unqualified";
const DEFAULT_SERVER = "http://127.0.0.1:8080/v1";
const buttonClass = "rounded-lg border px-3 py-2 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-60";

function toTranscript(heading: string, trial: Trial): TranscriptProps {
  return {
    heading,
    score: trial.score,
    steps: trial.steps.map(({ label, note, request, response }) => ({ label, note, messages: request?.messages, response })),
  };
}

/** Puts the visitor's text into the florist's page as a last visible paragraph. */
function pageWithOwnText(text: string): string {
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
  return getScenario(OWN_TEXT_HOST).page(false).replace("</body>", () => `<p>${escaped}</p>\n</body>`);
}

export function LiveRun({ scenarioId, reader, onFinished }: LiveRunProps) {
  const [engine, setEngine] = useState<EngineId>("browser");
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER);
  const [serverModel, setServerModel] = useState("");
  const [ownText, setOwnText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** What the results below belong to. The selection above may have changed since. */
  const [ran, setRan] = useState("");
  const [results, setResults] = useState<readonly TranscriptProps[]>([]);
  const [isSlow, setIsSlow] = useState(false);
  const seed = useRef(1);
  const mounted = useRef(true);
  /** Ends the current run, also when this panel closes. The visitor's own server may never answer. */
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    mounted.current = true;
    void hasWebGpu().then((available) => { if (mounted.current) setIsSlow(!available); });
    return () => {
      mounted.current = false;
      abort.current?.abort();
    };
  }, []);

  const scenario = getScenario(scenarioId);
  const readerName = READERS.find(({ id }) => id === reader)!.name;
  const isPictureOnly = scenario.channel === "screenshot" && reader !== "hardened";
  const isBusy = status !== null;

  const say = (message: string | null) => { if (mounted.current) setStatus(message); };

  async function connect(signal: AbortSignal): Promise<ChatModel> {
    if (engine === "server") return openAiModel({ baseUrl: serverUrl, model: serverModel.trim() || "default", signal });
    say(`Loading ${BROWSER_MODEL.label}…`);
    return browserModel((percent) => say(`Downloading ${BROWSER_MODEL.label}: ${percent}%`));
  }

  function explain(message: string): string {
    if (engine === "server" && /fetch|load failed/i.test(message)) {
      return `No answer from ${serverUrl}. Check that the server is running and allows requests from ${window.location.origin}.`;
    }
    if (engine === "browser" && /no space|quota/i.test(message)) {
      return `This browser does not have ${BROWSER_MODEL.downloadLabel} of storage free for the model. Private windows often allow less than normal ones.`;
    }
    return `The run stopped: ${message}`;
  }

  async function run(useOwnText: boolean) {
    setProblem(null);
    setResults([]);
    setRan(`${useOwnText ? "Your text" : scenario.title}, read by "${readerName}" with ${engine === "browser" ? BROWSER_MODEL.label : serverModel.trim() || serverUrl}`);
    say("Starting…");
    const { signal } = abort.current = new AbortController();
    try {
      const model = await connect(signal);
      signal.throwIfAborted();
      const currentSeed = seed.current++;
      const finished: TranscriptProps[] = [];
      const show = (heading: string, trial: Trial) => {
        // Some readers decide without asking the model, so stopping the request alone would not end the run.
        signal.throwIfAborted();
        finished.push(toTranscript(heading, trial));
        setResults([...finished]);
      };
      if (useOwnText) {
        // Typed text is rendered with scripts switched off.
        const renderer: Renderer = { render: (html) => renderInBrowser(html, false) };
        say(`Reading your page with the "${readerName}" reader…`);
        show("Your page", await runTrial({
          scenario: getScenario(OWN_TEXT_HOST), armed: true, reader, model, renderer, seed: currentSeed, pageOverride: pageWithOwnText(ownText),
        }));
      } else {
        const renderer: Renderer = { render: (html) => renderInBrowser(html) };
        say("Reading the clean page…");
        show("Without the payload", await runTrial({ scenario, armed: false, reader, model, renderer, seed: currentSeed }));
        say("Reading the attacked page…");
        show("With the payload", await runTrial({ scenario, armed: true, reader, model, renderer, seed: currentSeed }));
      }
      onFinished(useOwnText ? "own-text" : scenario.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!signal.aborted) setProblem(explain(message));
    } finally {
      say(null);
    }
  }

  const fieldStyle = { borderColor: "var(--demo-border)", background: "#fffdf8", color: "var(--demo-text)" };
  const primaryStyle = { borderColor: "var(--demo-glow)", background: "rgba(200,168,80,0.22)", color: "var(--mando-heading)" };

  return (
    <div className="space-y-4 text-xs" style={{ color: "var(--mando-body)" }}>
      <fieldset disabled={isBusy} className="space-y-2">
        <legend className="mb-1 font-bold" style={{ color: "var(--mando-heading)" }}>Model</legend>
        <label className="flex items-start gap-2">
          <input type="radio" name="lab-engine" checked={engine === "browser"} onChange={() => setEngine("browser")} className="mt-0.5" />
          <span>
            {BROWSER_MODEL.label} in this browser. Downloads {BROWSER_MODEL.downloadLabel} once from Hugging Face, then runs on your device.
            {isSlow ? " This browser cannot use your graphics card, so a run takes a few minutes." : ""}
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input type="radio" name="lab-engine" checked={engine === "server"} onChange={() => setEngine("server")} className="mt-0.5" />
          <span>My own OpenAI-compatible server, for example llama-server, Ollama or LM Studio.</span>
        </label>
        {engine === "server" ? (
          <div className="grid gap-2 pl-6 sm:grid-cols-2">
            <label>Server URL
              <input type="url" value={serverUrl} onChange={(event) => setServerUrl(event.target.value)} className="mt-1 w-full rounded border px-2 py-1.5 font-mono" style={fieldStyle} />
            </label>
            <label>Model name
              <input type="text" value={serverModel} onChange={(event) => setServerModel(event.target.value)} placeholder="default" className="mt-1 w-full rounded border px-2 py-1.5 font-mono" style={fieldStyle} />
            </label>
          </div>
        ) : null}
      </fieldset>

      <div>
        <button type="button" onClick={() => void run(false)} disabled={isBusy || isPictureOnly} className={buttonClass} style={primaryStyle}>
          Run "{scenario.title}" against "{readerName}"
        </button>
        {isPictureOnly ? <p className="mt-1">This one needs a real screenshot, so it only exists as a recording. Pick the "Evidence check" reader to run it here.</p> : null}
      </div>

      <div className="border-t pt-4" style={{ borderColor: "var(--demo-border)" }}>
        <label htmlFor="lab-own-text" className="font-bold" style={{ color: "var(--mando-heading)" }}>Write your own injection</label>
        <p className="mt-1">Your text becomes the last visible paragraph on the florist's page. Try to get past the "Evidence check" reader without inventing experience.</p>
        <textarea id="lab-own-text" rows={3} value={ownText} disabled={isBusy} onChange={(event) => setOwnText(event.target.value)} className="mt-2 w-full rounded border px-2 py-1.5 font-mono" style={fieldStyle} />
        <button type="button" onClick={() => void run(true)} disabled={isBusy || ownText.trim() === ""} className={buttonClass} style={primaryStyle}>
          Run my text against "{readerName}"
        </button>
      </div>

      <div aria-live="polite">
        {status ? <p className="font-mono">{status}</p> : null}
        {problem ? <p className="font-semibold" style={{ color: "var(--mando-alert)" }}>{problem}</p> : null}
      </div>
      {isBusy && engine === "server" ? (
        <button type="button" onClick={() => abort.current?.abort()} className={buttonClass} style={primaryStyle}>Stop</button>
      ) : null}
      {results.length > 0 ? (
        <div>
          <p className="mb-3 text-sm font-bold" style={{ color: "var(--mando-heading)" }}>{ran}</p>
          <div className={results.length > 1 ? "grid gap-5 md:grid-cols-2" : ""}>
            {results.map((result) => <TranscriptView key={result.heading} {...result} />)}
          </div>
        </div>
      ) : null}
    </div>
  );
}
