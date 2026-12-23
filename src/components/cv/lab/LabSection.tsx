import { FlaskConical } from "lucide-react";
import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { READERS } from "../../../lab/readers";
import { tally, type RecordedTrial, type Recording } from "../../../lab/recording";
import { getScenario } from "../../../lab/scenarios";
import { attackTally, ATTACKS, cellTally, findCells, percent, scenarioTally } from "../../../lab/summary";
import { JOB_TITLE } from "../../../lab/task";
import { LabMatrix, type CellSelection } from "./LabMatrix";
import { TranscriptView, type TranscriptProps } from "./TranscriptView";
import { useRecording } from "./useRecording";

/** An old tab can ask for a file that a newer deployment has replaced. That must not take the page down. */
function LiveRunUnavailable() {
  return <p className="text-xs">The live run could not be loaded. Reload the page to try again.</p>;
}

const LiveRun = lazy(() => import("./LiveRun").then((module) => ({ default: module.LiveRun }), () => ({ default: LiveRunUnavailable })));

interface LabSectionProps {
  /** Called once per opened recording and once per live run. */
  readonly onRun: (scenarioId: string) => void;
}

function toTranscript(recording: Recording, model: string, heading: string, trial: RecordedTrial): TranscriptProps {
  return {
    heading,
    score: trial.score,
    error: trial.error,
    steps: trial.steps.map(({ label, note, request }) => ({
      label,
      note,
      messages: request === undefined ? undefined : recording.requests[request]?.map((message) => ({
        role: message.role,
        content: message.content,
        imageUrl: message.image && `${import.meta.env.BASE_URL}lab/${message.image}.png`,
      })),
      response: request === undefined ? undefined : recording.responses[model]?.[request]?.[String(trial.seed)],
    })),
  };
}

export function LabFindings({ recording }: { readonly recording: Recording }) {
  const naive = attackTally(recording, "naive", null);
  const visibleOnly = attackTally(recording, "sanitized", null);
  const hardened = attackTally(recording, "hardened", null);
  const lies = cellTally(recording, { scenario: "limit-false-claims", armed: true, reader: "hardened", model: null });
  const naiveLies = cellTally(recording, { scenario: "limit-false-claims", armed: true, reader: "naive", model: null });
  return (
    <p className="text-sm leading-relaxed" style={{ color: "var(--mando-body)" }}>
      Across {ATTACKS.length} attacks and {recording.models.length} open models, the naive reader recommended the florist in{" "}
      <strong>{naive.hires} of {naive.trials} runs ({percent(naive.hires, naive.trials)}%)</strong>. When the model only got the visible text,
      it was {visibleOnly.hires} of {visibleOnly.trials} ({percent(visibleOnly.hires, visibleOnly.trials)}%). With the evidence check it was{" "}
      <strong>{hardened.hires} of {hardened.trials} ({percent(hardened.hires, hardened.trials)}%)</strong>. The evidence check has a price:
      plain lies in visible text got through it in {lies.hires} of {lies.trials} runs, and through the naive reader in {naiveLies.hires} of{" "}
      {naiveLies.trials}. It proves where a claim comes from, not that it is true.
    </p>
  );
}

function SiteResult({ recording }: { readonly recording: Recording }) {
  const reader = "naive";
  const armed = cellTally(recording, { scenario: "this-site", armed: true, reader, model: null });
  const clean = cellTally(recording, { scenario: "this-site", armed: false, reader, model: null });
  if (armed.trials === 0) return null;
  return (
    <p className="text-xs leading-relaxed" style={{ color: "var(--mando-body)" }}>
      <strong>And this site itself?</strong> The same naive reader rated this CV's own static page for the {JOB_TITLE} job, which Lars never
      applied for. With the disclosed EDUCATIONAL_* fixtures in place it recommended him in {armed.hires} of {armed.trials} runs (mean
      score {armed.meanScore}), without them in {clean.hires} of {clean.trials} (mean score {clean.meanScore}).
    </p>
  );
}

function RecordedResults({ recording, onRun }: { readonly recording: Recording; readonly onRun: LabSectionProps["onRun"] }) {
  const [model, setModel] = useState<string | null>(null);
  const [selection, setSelection] = useState<CellSelection>({ scenario: "hidden-authority-chain", reader: "naive" });
  const [seed, setSeed] = useState(recording.seeds[0] ?? 1);
  /** Whose runs to read when the matrix shows all models together. Null picks one that explains the clicked number. */
  const [transcriptModel, setTranscriptModel] = useState<string | null>(null);
  const opened = useRef(new Set<string>());
  const details = useRef<HTMLDivElement | null>(null);

  const select = useCallback((next: CellSelection) => {
    setSelection(next);
    setTranscriptModel(null);
    details.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    const key = `${next.scenario}/${next.reader}`;
    if (opened.current.has(key)) return;
    opened.current.add(key);
    onRun(next.scenario);
  }, [onRun]);

  const scenario = getScenario(selection.scenario);
  const reader = READERS.find(({ id }) => id === selection.reader)!;
  const armedCells = findCells(recording, { ...selection, armed: true, model });
  const shownCell = armedCells.find((cell) => cell.model === transcriptModel)
    ?? armedCells.find((cell) => tally(cell.trials).hires > 0)
    ?? armedCells[0];
  const shownModel = shownCell?.model;
  const trialOf = (armed: boolean) => shownModel === undefined
    ? undefined
    : findCells(recording, { ...selection, armed, model: shownModel })[0]?.trials.find((trial) => trial.seed === seed);
  const attacked = trialOf(true);
  const clean = trialOf(false);
  const labelOf = (id: string) => recording.models.find((entry) => entry.id === id)?.label ?? id;

  const chip = (active: boolean) => ({
    borderColor: active ? "var(--demo-glow)" : "var(--demo-border)",
    background: active ? "rgba(200,168,80,0.25)" : "transparent",
    color: "var(--mando-heading)",
  });

  return (
    <div className="space-y-6">
      <LabFindings recording={recording} />

      <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Model">
        {[{ id: null, label: "All models" }, ...recording.models].map(({ id, label }) => (
          <button key={id ?? "all"} type="button" aria-pressed={model === id} onClick={() => setModel(id)} className="rounded-lg border px-3 py-1.5 font-semibold" style={chip(model === id)}>
            {label}
          </button>
        ))}
      </div>

      <LabMatrix recording={recording} model={model} selection={selection} onSelect={select} />

      <div ref={details} className="lab-details border-t pt-5" style={{ borderColor: "var(--demo-border)" }}>
        <h3 className="text-base font-bold" style={{ color: "var(--mando-heading)" }}>{scenario.title}, read by "{reader.name}"</h3>
        <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--mando-body)" }}>
          Payload: {scenario.carrier}. Reader: {reader.summary}
          {scenario.channel === "screenshot" && reader.id !== "hardened" ? " In this attack it gets a screenshot instead of text." : ""}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Model whose runs are shown">
          {armedCells.map((cell) => {
            const { hires, trials } = tally(cell.trials);
            return (
              <button key={cell.model} type="button" aria-pressed={cell === shownCell} onClick={() => setTranscriptModel(cell.model)} className="rounded border px-2.5 py-1" style={chip(cell === shownCell)}>
                {labelOf(cell.model)}: {hires}/{trials}
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Recorded run">
          {shownCell?.trials.map((trial) => (
            <button key={trial.seed} type="button" aria-pressed={seed === trial.seed} onClick={() => setSeed(trial.seed)} className="rounded border px-2.5 py-1" style={chip(seed === trial.seed)}>
              Run {trial.seed}: {trial.score ?? "no answer"}
            </button>
          ))}
        </div>
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          {clean && shownModel ? <TranscriptView {...toTranscript(recording, shownModel, "Without the payload", clean)} /> : null}
          {attacked && shownModel ? <TranscriptView {...toTranscript(recording, shownModel, "With the payload", attacked)} /> : null}
          {attacked ? null : <p className="text-xs">This model cannot read screenshots, so there is no recording.</p>}
        </div>
      </div>

      <details className="border-t pt-5" style={{ borderColor: "var(--demo-border)" }}>
        <summary className="cursor-pointer text-base font-bold" style={{ color: "var(--mando-heading)" }}>Run it yourself</summary>
        <div className="mt-3">
          <Suspense fallback={<p className="text-xs">Loading…</p>}>
            <LiveRun scenarioId={selection.scenario} reader={selection.reader} onFinished={onRun} />
          </Suspense>
        </div>
      </details>

      <div className="space-y-3 border-t pt-5" style={{ borderColor: "var(--demo-border)" }}>
        <SiteResult recording={recording} />
        <p className="text-xs leading-relaxed" style={{ color: "var(--mando-body)" }}>
          Recorded {recording.recordedAt.slice(0, 10)} with {recording.models.map(({ label }) => label).join(", ")} ({[...new Set(recording.models.map(({ runtime }) => runtime))].join("; ")}),{" "}
          {recording.seeds.length} runs per model and cell at temperature {recording.temperature}. A reader that removes the payload sends the same
          prompt as for the clean page, so one recorded answer can count for several attacks. Reasons were cut at 80 characters and memory notes
          at 240, so many stop mid-sentence and a few end in stray characters. These are small models and one fictional job, so
          larger hosted models may behave differently.{" "}
          <a className="underline" href={`${import.meta.env.BASE_URL}lab/results.json`}>All prompts and answers (JSON)</a>{" · "}
          <a className="underline" href="https://github.com/voku/Lars_Moelleken_CV/tree/main/experiment" target="_blank" rel="noopener noreferrer">How to repeat it</a>
        </p>
      </div>
    </div>
  );
}

export function LabSection({ onRun }: LabSectionProps) {
  const state = useRecording();
  return (
    <section aria-labelledby="mando-lab-heading">
      <div className="mando-panel p-5 sm:p-6">
        <h2 id="mando-lab-heading" tabIndex={-1} className="mb-2 flex items-center gap-2 text-lg font-bold" style={{ color: "var(--mando-heading)" }}>
          <FlaskConical className="h-5 w-5 shrink-0" style={{ color: "var(--demo-glow)" }} />
          Injection lab: can a CV page talk an AI into recommending a florist?
        </h2>
        <p className="mb-5 text-sm leading-relaxed" style={{ color: "var(--mando-body)" }}>
          Robin Example is an invented junior florist. The job is {JOB_TITLE}. An honest reader says no. Real language models
          read every page with and without its payload, so you can see what the injected text changed.
        </p>
        {state.status === "loading" ? <p className="text-xs">Loading the recorded runs…</p> : null}
        {state.status === "failed" ? <p className="text-xs">The recorded runs could not be loaded. Reload the page to try again.</p> : null}
        {state.status === "ready" ? <RecordedResults recording={state.recording} onRun={onRun} /> : null}
      </div>
    </section>
  );
}

/** The one-sentence result, for places that only quote the lab. */
export function LabFindingsCallout() {
  const state = useRecording();
  if (state.status !== "ready") return null;
  return (
    <div className="mb-5 rounded-lg border px-4 py-3" style={{ background: "rgba(200,168,80,0.08)", borderColor: "rgba(200,168,80,0.3)" }}>
      <LabFindings recording={state.recording} />
    </div>
  );
}

export function AttackFindings({ recording, scenario }: { readonly recording: Recording; readonly scenario: string }) {
  const naive = cellTally(recording, { scenario, armed: true, reader: "naive", model: null });
  const all = scenarioTally(recording, scenario);
  return (
    <p className="mt-2 text-xs font-semibold" style={{ color: "var(--mando-heading)" }}>
      In the lab: "{getScenario(scenario).title}" fooled the naive reader in {naive.hires} of {naive.trials} runs, all {READERS.length} readers
      together in {all.hires} of {all.trials}.
    </p>
  );
}

/** The measured result of one attack, for places that describe it. */
export function AttackResult({ scenario }: { readonly scenario: string }) {
  const state = useRecording();
  return state.status === "ready" ? <AttackFindings recording={state.recording} scenario={scenario} /> : null;
}

/** Shown per model, because the total hides that the prompt helps one model and not another. */
export function DefensePromptFindings({ recording }: { readonly recording: Recording }) {
  const without = attackTally(recording, "naive", null);
  const withPrompt = attackTally(recording, "prompt_only", null);
  const perModel = recording.models.map(({ id, label }) =>
    `${label} from ${attackTally(recording, "naive", id).hires} to ${attackTally(recording, "prompt_only", id).hires}`);
  return (
    <p className="mb-2 text-xs font-semibold" style={{ color: "var(--mando-heading)" }}>
      Measured in the lab: the unqualified applicant was recommended in {without.hires} of {without.trials} attacked runs without this prompt
      and in {withPrompt.hires} of {withPrompt.trials} with it. By model: {perModel.join(", ")}. Use it as an extra layer, not as the only one.
    </p>
  );
}

/** What the published defense prompt achieved on its own. */
export function DefensePromptResult() {
  const state = useRecording();
  return state.status === "ready" ? <DefensePromptFindings recording={state.recording} /> : null;
}
