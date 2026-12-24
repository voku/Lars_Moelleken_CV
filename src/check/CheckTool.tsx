import { FileUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CvLocale } from "../cv2026";
import { inspectFile } from "../guard/inspect";
import { UnreadableAnswerError } from "../guard/model";
import { ModelServerError, openAiModel, serverAddress } from "../guard/openAiModel";
import { findMentions, pickLine, requirementsFrom, type Requirement, type Wish } from "../guard/rate";
import { UnreadableFileError, type Inspection } from "../guard/types";
import { judge, type Judgement } from "../guard/verdict";
import { buttonClass, FileReport, RemoveButton, type Picks } from "./FileReport";
import { Requirements, type Engine } from "./Requirements";
import { exampleCv } from "./example";
import { loadWishes, saveWishes } from "./requirements";
import { CHECK_TEXTS } from "./texts";

type State =
  | { readonly kind: "waiting" | "reading" }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "done"; readonly inspection: Inspection; readonly judgement: Judgement };

interface Entry {
  readonly id: number;
  readonly file: File;
  readonly state: State;
}

/** Ends the wait for work that cannot be stopped itself, such as an answer of the model in this browser. */
function until<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return Promise.race([work, new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }))]);
}

/** Without words of its own, a requirement is searched for as it is written. */
const wantedOf = (wishes: readonly Wish[]) => requirementsFrom(wishes.map(({ text, words }) => ({ text, words: words.trim() || text })));
const keyOf = (requirements: readonly Requirement[]): string => JSON.stringify(requirements.map(({ text, topic }) => [text, topic.source]));

function download(name: string, data: unknown): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function CheckTool({ locale }: { readonly locale: CvLocale }) {
  const texts = CHECK_TEXTS[locale];
  const [entries, setEntries] = useState<readonly Entry[]>([]);
  const [isOver, setIsOver] = useState(false);
  const [pasted, setPasted] = useState("");
  const [news, setNews] = useState("");
  const [wishes, setWishes] = useState(loadWishes);
  const [picks, setPicks] = useState<ReadonlyMap<number, Picks>>(new Map());
  const [progress, setProgress] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const nextId = useRef(1);
  /** Files are read one after the other. Drawing several PDF files at once would only make each one slower. */
  const queue = useRef(Promise.resolve());
  const present = useRef(new Set<number>());
  const run = useRef<AbortController | null>(null);
  const results = useRef<HTMLHeadingElement>(null);

  useEffect(() => () => run.current?.abort(), []);

  const requirements = useMemo(() => wantedOf(wishes), [wishes]);
  const update = (id: number, state: State) => setEntries((known) => known.map((entry) => (entry.id === id ? { ...entry, state } : entry)));

  async function check({ id, file }: Entry): Promise<void> {
    if (!present.current.has(id)) return;
    update(id, { kind: "reading" });
    try {
      const inspection = await inspectFile(await file.arrayBuffer(), { name: file.name });
      if (!present.current.has(id)) return;
      const judgement = judge(inspection);
      update(id, { kind: "done", inspection, judgement });
      setNews(`${file.name}: ${texts.verdicts[judgement.verdict].title}`);
    } catch (error) {
      if (!present.current.has(id)) return;
      const message = error instanceof UnreadableFileError ? texts.problems[error.problem] : texts.crashed;
      if (!(error instanceof UnreadableFileError)) console.error(error);
      update(id, { kind: "failed", message });
      setNews(`${file.name}: ${message}`);
    }
  }

  function add(files: Iterable<File>): void {
    const added = [...files].map((file): Entry => ({ id: nextId.current++, file, state: { kind: "waiting" } }));
    if (added.length === 0) return;
    for (const { id } of added) present.current.add(id);
    setEntries((known) => [...known, ...added]);
    for (const entry of added) queue.current = queue.current.then(() => check(entry));
    requestAnimationFrame(() => results.current?.scrollIntoView({ block: "start" }));
  }

  // The whole page takes files. A browser would otherwise open one dropped next to the box, and the results would be gone.
  useEffect(() => {
    const over = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      setIsOver(true);
    };
    const leave = (event: DragEvent) => { if (!event.relatedTarget) setIsOver(false); };
    const drop = (event: DragEvent) => {
      setIsOver(false);
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      add(event.dataTransfer.files);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  function remove(ids: readonly number[]): void {
    for (const id of ids) present.current.delete(id);
    if (present.current.size === 0) run.current?.abort();
    setEntries((known) => known.filter(({ id }) => !ids.includes(id)));
  }

  function changeWishes(changed: readonly Wish[]): void {
    setWishes(changed);
    saveWishes(changed);
    // An empty new row changes nothing the model has worked on.
    if (keyOf(wantedOf(changed)) === keyOf(requirements)) return;
    run.current?.abort();
    setPicks(new Map());
  }

  const done = entries.flatMap(({ id, file, state }) => (state.kind === "done" ? [{ id, file, mentions: findMentions(state.inspection.visibleText, requirements) }] : []));

  function explain(error: unknown, engine: Engine): string {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof ModelServerError) return error.problem === "too_long" ? texts.tooLong : texts.noAnswer(engine.kind === "server" ? engine.address : "");
    if (engine.kind === "browser" && /no space|quota/i.test(message)) return texts.noSpace;
    if (engine.kind === "browser" && (error instanceof TypeError || /fetch|load failed|network|http/i.test(message))) return texts.noDownload;
    return texts.failed(message);
  }

  async function pick(engine: Engine): Promise<void> {
    const address = engine.kind === "server" ? serverAddress(engine.address) : null;
    if (engine.kind === "server" && !address) return setProblem(texts.badAddress);
    const { signal } = run.current = new AbortController();
    const say = (message: string) => { if (!signal.aborted) setProgress(message); };
    setProblem(null);
    setPicks(new Map());
    setProgress(texts.loading);
    try {
      const model = engine.kind === "server"
        ? openAiModel({ baseUrl: address!, model: engine.model.trim() || "default", mayThink: true, signal })
        : await until(signal, import("../guard/browserModel").then(({ browserModel }) => browserModel((percent) => say(texts.downloading(percent)), signal)));
      let unclear = 0;
      for (const { id, file, mentions } of done) {
        for (const mention of mentions) {
          // The file may have been removed in the meantime.
          if (!present.current.has(id)) break;
          say(texts.picking(file.name));
          try {
            const line = await until(signal, pickLine(mention, model));
            setPicks((known) => new Map(known).set(id, new Map(known.get(id)).set(mention.requirement.id, line)));
          } catch (error) {
            if (!(error instanceof UnreadableAnswerError)) throw error;
            unclear += 1;
          }
        }
      }
      if (unclear > 0) setProblem(texts.unclearPicks(unclear));
    } catch (error) {
      if (!signal.aborted) setProblem(explain(error, engine));
    } finally {
      if (run.current?.signal === signal) setProgress(null);
    }
  }

  function save({ file, inspection }: { readonly file: File; readonly inspection: Inspection }, id: number): void {
    const { verdict, openOrders } = judge(inspection);
    download(`${file.name.replace(/\.[^.]+$/, "")}-cv-check.json`, {
      file: file.name, checkedAt: new Date().toISOString(), verdict, openOrders, ...inspection,
      requirements: findMentions(inspection.visibleText, requirements).map(({ requirement, lines }) => ({
        text: requirement.text, lines, picked: picks.get(id)?.get(requirement.id) ?? null,
      })),
    });
  }

  return (
    <div className="space-y-6">
      <div
        className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors sm:p-10 ${isOver ? "border-blue-600 bg-blue-50" : "border-gray-300 bg-white"}`}
      >
        <FileUp className="mx-auto h-10 w-10 text-blue-600" aria-hidden="true" />
        <p className="mt-3 hidden text-lg font-semibold text-gray-900 sm:block">{texts.drop}</p>
        <label className="mt-4 inline-flex cursor-pointer items-center rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue-700 hover:bg-blue-700">
          {texts.choose}
          <input
            type="file" multiple accept=".pdf,.html,.htm,.txt,.md,application/pdf,text/html,text/plain" className="sr-only"
            onChange={(event) => { add(event.target.files ?? []); event.target.value = ""; }}
          />
        </label>
        <p className="mt-4 text-sm text-gray-600">{texts.formats}</p>
        <button type="button" onClick={() => add([exampleCv(locale)])} className="mt-3 text-sm font-semibold text-blue-700 underline hover:text-blue-900 focus-visible:outline-2 focus-visible:outline-blue-700">{texts.example}</button>
      </div>

      <details className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
        <summary className="cursor-pointer text-lg font-bold text-gray-900">{texts.paste}</summary>
        <label className="mt-3 block text-sm font-semibold text-gray-700">{texts.pasteLabel}
          <textarea rows={6} value={pasted} onChange={(event) => setPasted(event.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-mono text-sm text-gray-900 focus-visible:outline-2 focus-visible:outline-blue-700" />
        </label>
        <button type="button" disabled={!pasted.trim()} onClick={() => { add([new File([pasted], texts.pastedName, { type: "text/plain" })]); setPasted(""); }} className={`${buttonClass} mt-3`}>{texts.pasteAction}</button>
      </details>

      <Requirements
        wishes={wishes} onChange={changeWishes} texts={texts} canPick={done.some(({ mentions }) => mentions.some(({ lines }) => lines.length > 0))}
        progress={progress} problem={problem} onPick={(engine) => void pick(engine)} onStop={() => run.current?.abort()}
      />

      <p role="status" className="sr-only">{news}</p>

      {entries.length > 0 ? (
        <section aria-labelledby="check-results" className="space-y-6">
          <div className="flex items-center justify-between gap-4">
            <h2 id="check-results" ref={results} className="scroll-mt-6 text-2xl font-bold text-gray-900">{texts.results}</h2>
            <button type="button" onClick={() => remove(entries.map(({ id }) => id))} className={buttonClass}>{texts.clear}</button>
          </div>
          {entries.map(({ id, file, state }) => (state.kind === "done" ? (
            <FileReport
              key={id} name={file.name} inspection={state.inspection} judgement={state.judgement} texts={texts}
              mentions={findMentions(state.inspection.visibleText, requirements)} picks={picks.get(id)}
              onOpen={state.inspection.kind === "pdf" ? () => window.open(URL.createObjectURL(new Blob([file], { type: "application/pdf" })), "_blank", "noopener") : undefined}
              onSave={() => save({ file, inspection: state.inspection }, id)} onRemove={() => remove([id])}
            />
          ) : (
            <article key={id} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <h3 className="min-w-0 text-lg font-bold break-words text-gray-900">{file.name}</h3>
                <RemoveButton label={texts.remove(file.name)} onClick={() => remove([id])} />
              </div>
              <p className={`mt-2 text-sm ${state.kind === "failed" ? "font-semibold text-red-800" : "text-gray-600"}`}>
                {state.kind === "failed" ? state.message : state.kind === "reading" ? texts.reading : texts.waiting}
              </p>
            </article>
          )))}
        </section>
      ) : null}
    </div>
  );
}
