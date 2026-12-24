import { Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Wish } from "../guard/rate";
import { buttonClass } from "./FileReport";
import type { CheckTexts } from "./texts";

export type Engine = { readonly kind: "browser" } | { readonly kind: "server"; readonly address: string; readonly model: string };

const fieldClass = "mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus-visible:outline-2 focus-visible:outline-blue-700";

interface RequirementsProps {
  readonly wishes: readonly Wish[];
  readonly onChange: (wishes: readonly Wish[]) => void;
  readonly texts: CheckTexts;
  /** False while there is no line to pick from. */
  readonly canPick: boolean;
  /** What the model is doing right now. */
  readonly progress: string | null;
  readonly problem: string | null;
  readonly onPick: (engine: Engine) => void;
  readonly onStop: () => void;
}

export function Requirements({ wishes, onChange, texts, canPick, progress, problem, onPick, onStop }: RequirementsProps) {
  const [kind, setKind] = useState<Engine["kind"]>("browser");
  const [address, setAddress] = useState("http://127.0.0.1:8080/v1");
  const [model, setModel] = useState("");
  const [isSlow, setIsSlow] = useState(false);
  const [isOpen, setIsOpen] = useState(() => wishes.some(({ text }) => text));
  const [isModelOpen, setIsModelOpen] = useState(false);
  const set = (row: number, change: Partial<Wish>) => onChange(wishes.map((wish, index) => (index === row ? { ...wish, ...change } : wish)));

  useEffect(() => {
    if (!isModelOpen) return;
    let isCurrent = true;
    void import("../guard/browserModel").then(({ hasWebGpu }) => hasWebGpu()).then((available) => { if (isCurrent) setIsSlow(!available); });
    return () => { isCurrent = false; };
  }, [isModelOpen]);

  return (
    <details className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6" open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-lg font-bold text-gray-900">{texts.needsTitle}</summary>
      <p className="mt-2 text-sm text-gray-600">{texts.needsMeaning}</p>

      <ul className="mt-4 space-y-4">
        {wishes.map(({ text, words }, row) => (
          <li key={row} className="flex items-end gap-3">
            <div className="grid grow gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold text-gray-700">{texts.need}
                <input type="text" value={text} placeholder={texts.needExample} onChange={(event) => set(row, { text: event.target.value })} className={fieldClass} />
              </label>
              <label className="text-sm font-semibold text-gray-700">{texts.words}
                <input type="text" value={words} placeholder={texts.wordsExample} onChange={(event) => set(row, { words: event.target.value })} className={fieldClass} />
              </label>
            </div>
            <button type="button" aria-label={texts.removeNeed(row + 1)} onClick={() => onChange(wishes.length > 1 ? wishes.filter((_, index) => index !== row) : [{ text: "", words: "" }])}
              className="mb-1 rounded-lg p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900 focus-visible:outline-2 focus-visible:outline-blue-700">
              <X className="h-5 w-5" />
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-gray-600">{texts.wordsHint}</p>
      <button type="button" onClick={() => onChange([...wishes, { text: "", words: "" }])} className={`${buttonClass} mt-4`}>
        <Plus className="h-4 w-4" />{texts.addNeed}
      </button>

      <details className="mt-6 border-t border-gray-100 pt-4" onToggle={(event) => setIsModelOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer font-bold text-gray-900">{texts.modelTitle}</summary>
        <p className="mt-2 text-sm text-gray-600">{texts.modelMeaning}</p>
        <fieldset disabled={progress !== null} className="mt-4 space-y-3 text-sm text-gray-800">
          <legend className="sr-only">{texts.modelTitle}</legend>
          <label className="flex items-start gap-3">
            <input type="radio" name="check-engine" checked={kind === "browser"} onChange={() => setKind("browser")} className="mt-1" />
            <span>{texts.modelBrowser}{isSlow ? ` ${texts.modelSlow}` : ""}</span>
          </label>
          <label className="flex items-start gap-3">
            <input type="radio" name="check-engine" checked={kind === "server"} onChange={() => setKind("server")} className="mt-1" />
            <span>{texts.modelServer} {texts.modelServerMeaning}</span>
          </label>
          {kind === "server" ? (
            <div className="grid gap-3 pl-7 sm:grid-cols-2">
              <label className="font-semibold">{texts.address}
                <input type="text" inputMode="url" value={address} onChange={(event) => setAddress(event.target.value)} className={fieldClass} />
              </label>
              <label className="font-semibold">{texts.modelName}
                <input type="text" value={model} placeholder="default" onChange={(event) => setModel(event.target.value)} className={fieldClass} />
              </label>
            </div>
          ) : null}
        </fieldset>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {progress === null ? (
            <button type="button" disabled={!canPick} onClick={() => onPick(kind === "browser" ? { kind } : { kind, address, model })} className={buttonClass}>{texts.start}</button>
          ) : <button type="button" onClick={onStop} className={buttonClass}>{texts.stop}</button>}
          <span role="status" className="text-sm text-gray-700">{progress}</span>
        </div>
        {problem ? <p role="alert" className="mt-3 text-sm font-semibold break-words text-red-800">{problem}</p> : null}
      </details>
    </details>
  );
}
