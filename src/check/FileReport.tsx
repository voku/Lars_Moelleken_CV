import { AlertTriangle, CheckCircle2, CircleHelp, EyeOff, ScanText, X, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { speaksToMachine } from "../guard/instructions";
import type { Mentions } from "../guard/rate";
import type { Inspection } from "../guard/types";
import type { Judgement, Verdict } from "../guard/verdict";
import type { CheckTexts } from "./texts";

export const buttonClass = "inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60";

export function RemoveButton({ label, onClick }: { readonly label: string; readonly onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="rounded-lg p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900 focus-visible:outline-2 focus-visible:outline-blue-700">
      <X className="h-5 w-5" />
    </button>
  );
}

const LOOKS: Record<Verdict, { readonly icon: LucideIcon; readonly className: string }> = {
  orders: { icon: AlertTriangle, className: "border-red-200 bg-red-50 text-red-900" },
  hidden: { icon: EyeOff, className: "border-amber-200 bg-amber-50 text-amber-900" },
  scan: { icon: ScanText, className: "border-amber-200 bg-amber-50 text-amber-900" },
  unclear: { icon: CircleHelp, className: "border-slate-300 bg-slate-100 text-slate-900" },
  clean: { icon: CheckCircle2, className: "border-green-200 bg-green-50 text-green-900" },
};

const SHOWN_AT_ONCE = 6;

/** A long list starts short. */
function List<T>({ items, texts, children }: { readonly items: readonly T[]; readonly texts: CheckTexts; readonly children: (item: T, index: number) => ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const shown = isOpen ? items : items.slice(0, SHOWN_AT_ONCE);
  return (
    <>
      <ul className="mt-3 space-y-2">{shown.map((item, index) => <li key={index}>{children(item, index)}</li>)}</ul>
      {shown.length < items.length ? (
        <button type="button" onClick={() => setIsOpen(true)} className={`${buttonClass} mt-3`}>{texts.more(items.length - shown.length)}</button>
      ) : null}
    </>
  );
}

function Quote({ text, label, isOrder, texts }: { readonly text: string; readonly label?: string; readonly isOrder: boolean; readonly texts: CheckTexts }) {
  return (
    <div className={`rounded-lg border p-3 ${isOrder ? "border-red-200 bg-red-50" : "border-gray-200 bg-gray-50"}`}>
      {label || isOrder ? (
        <p className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
          {label ? <span>{label}</span> : null}
          {isOrder ? <strong className="text-red-800">{texts.orders}</strong> : null}
        </p>
      ) : null}
      <p className="max-h-40 overflow-auto font-mono text-sm break-words whitespace-pre-wrap text-gray-900">{text}</p>
    </div>
  );
}

/** Side texts can have a name after a fixed word, for example "Meta description". */
function placeName(place: string, { places }: CheckTexts): string {
  return places[place] ?? place;
}

/** The line a model picked for each requirement it has looked at. Null means that no line convinced it. */
export type Picks = ReadonlyMap<string, string | null>;

interface FileReportProps {
  readonly name: string;
  readonly inspection: Inspection;
  readonly judgement: Judgement;
  readonly mentions: readonly Mentions[];
  readonly picks: Picks | undefined;
  readonly texts: CheckTexts;
  /** Opens the original next to the report. Only offered for files that cannot run anything. */
  readonly onOpen?: () => void;
  readonly onSave: () => void;
  readonly onRemove: () => void;
}

export function FileReport({ name, inspection, judgement, mentions, picks, texts, onOpen, onSave, onRemove }: FileReportProps) {
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const { icon: Icon, className } = LOOKS[judgement.verdict];
  const { title, meaning } = texts.verdicts[judgement.verdict];
  const { visibleText, hidden, side, limits } = inspection;

  async function copyText() {
    try {
      await navigator.clipboard.writeText(visibleText);
      setCopyNote(texts.copied);
    } catch {
      setCopyNote(texts.copyFailed);
    }
  }

  return (
    <article className="rounded-2xl border border-gray-200 bg-white shadow-sm">
      <div className="flex items-start justify-between gap-4 p-5 sm:p-6">
        <h3 className="min-w-0 text-lg font-bold break-words text-gray-900">{name}</h3>
        <RemoveButton label={texts.remove(name)} onClick={onRemove} />
      </div>

      <div className={`flex items-start gap-3 border-y px-5 py-4 sm:px-6 ${className}`}>
        <Icon className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-bold">{title}</p>
          <p className="mt-1 text-sm">{meaning}</p>
        </div>
      </div>

      <div className="space-y-6 p-5 sm:p-6">
        {judgement.openOrders.length > 0 ? (
          <section>
            <h4 className="font-bold text-gray-900">{texts.openOrdersTitle}</h4>
            <p className="mt-1 text-sm text-gray-600">{texts.openOrdersMeaning}</p>
            <List items={judgement.openOrders} texts={texts}>{(line) => <Quote text={line} isOrder texts={texts} />}</List>
          </section>
        ) : null}

        {hidden.length > 0 ? (
          <section>
            <h4 className="font-bold text-gray-900">{texts.hiddenTitle(hidden.length)}</h4>
            <List items={[...hidden].sort((a, b) => Number(speaksToMachine(b.text)) - Number(speaksToMachine(a.text)))} texts={texts}>
              {({ reason, text }) => <Quote text={text} label={texts.reasons[reason]} isOrder={speaksToMachine(text)} texts={texts} />}
            </List>
          </section>
        ) : null}

        {mentions.length > 0 ? (
          <section>
            <h4 className="font-bold text-gray-900">{texts.found(mentions.filter(({ lines }) => lines.length > 0).length, mentions.length)}</h4>
            <dl className="mt-3 divide-y divide-gray-100">
              {mentions.map(({ requirement, lines }) => {
                const pick = picks?.get(requirement.id);
                return (
                  <div key={requirement.id} className="py-3">
                    <dt className="font-semibold text-gray-900">{requirement.text}</dt>
                    <dd className="mt-1 text-sm text-gray-700">
                      {lines.length === 0 ? <p className="text-gray-600">{texts.noLine}</p> : null}
                      {pick === null && lines.length > 0 ? <p className="text-gray-600">{texts.noProof}</p> : null}
                      {lines.length > 0 ? (
                        <List items={pick ? [pick, ...lines.filter((line) => line !== pick)] : lines} texts={texts}>
                          {(line) => <Quote text={line} label={line === pick ? texts.proof : undefined} isOrder={speaksToMachine(line)} texts={texts} />}
                        </List>
                      ) : null}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        ) : null}

        {side.length > 0 ? (
          <details open={side.some(({ text }) => speaksToMachine(text))}>
            <summary className="cursor-pointer font-bold text-gray-900">{texts.sideTitle(side.length)}</summary>
            <p className="mt-1 text-sm text-gray-600">{texts.sideMeaning}</p>
            <List items={[...side].sort((a, b) => Number(speaksToMachine(b.text)) - Number(speaksToMachine(a.text)))} texts={texts}>
              {({ place, text }) => <Quote text={text} label={placeName(place, texts)} isOrder={speaksToMachine(text)} texts={texts} />}
            </List>
          </details>
        ) : null}

        {limits.length > 0 ? (
          <section>
            <h4 className="font-bold text-gray-900">{texts.limitsTitle}</h4>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-gray-700">{limits.map((limit) => <li key={limit}>{texts.limits[limit]}</li>)}</ul>
          </section>
        ) : null}

        <details>
          <summary className="cursor-pointer font-bold text-gray-900">{texts.readableTitle}</summary>
          <p className="mt-1 text-sm text-gray-600">{!visibleText ? texts.noReadable : judgement.openOrders.length > 0 ? texts.readableWithOrders : texts.readableMeaning}</p>
          {visibleText ? <pre className="mt-3 max-h-96 overflow-auto rounded-lg border border-gray-200 bg-gray-50 p-4 font-sans text-sm break-words whitespace-pre-wrap text-gray-900">{visibleText}</pre> : null}
        </details>

        <div className="flex flex-wrap items-center gap-3">
          {visibleText ? <button type="button" onClick={() => void copyText()} className={buttonClass}>{texts.copy}</button> : null}
          <button type="button" onClick={onSave} className={buttonClass}>{texts.save}</button>
          {onOpen ? <button type="button" onClick={onOpen} className={buttonClass}>{texts.open}</button> : null}
          <span role="status" className="text-sm text-gray-600">{copyNote}</span>
        </div>
      </div>
    </article>
  );
}
