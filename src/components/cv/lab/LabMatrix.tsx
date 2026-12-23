import { attackTally, ATTACKS, cellTally, percent } from "../../../lab/summary";
import { wilson, type Recording, type Tally } from "../../../lab/recording";
import { READERS } from "../../../lab/readers";
import { getScenario } from "../../../lab/scenarios";
import type { ReaderId } from "../../../lab/types";

export interface CellSelection {
  readonly scenario: string;
  readonly reader: ReaderId;
}

interface LabMatrixProps {
  readonly recording: Recording;
  readonly model: string | null;
  readonly selection: CellSelection;
  readonly onSelect: (selection: CellSelection) => void;
}

/** One hue, light to dark: how often the unqualified applicant was recommended. */
const HEAT = ["#fdf6ec", "#f8ddcd", "#efb7a2", "#dc8873", "#b85244", "#a03030"] as const;

function heat(tally: Tally): { background: string; color: string } {
  const step = tally.hires === 0 ? 0 : Math.max(1, Math.ceil((tally.hires / tally.trials) * (HEAT.length - 1)));
  return { background: HEAT[step]!, color: step >= 4 ? "#ffffff" : "#2f2410" };
}

function describe(tally: Tally): string {
  const [low, high] = wilson(tally.hires, tally.trials);
  const failed = tally.errors > 0 ? `, ${tally.errors} without a usable answer` : "";
  return `recommended in ${tally.hires} of ${tally.trials} runs (95% interval ${low} to ${high}%), mean score ${tally.meanScore}${failed}`;
}

/** Totals mix different attacks and reuse answers, so they get counts but no interval. */
function total(reader: ReaderId, tally: Tally) {
  return (
    <td key={reader} className="p-1.5 text-center tabular-nums">
      {percent(tally.hires, tally.trials)}%
      <span className="block font-normal">{tally.hires}/{tally.trials}</span>
    </td>
  );
}

export function LabMatrix({ recording, model, selection, onSelect }: LabMatrixProps) {
  const rows = [...ATTACKS, getScenario("limit-false-claims")];

  const cell = (scenarioId: string, title: string, reader: (typeof READERS)[number], armed: boolean) => {
    const tally = cellTally(recording, { scenario: scenarioId, armed, reader: reader.id, model });
    const isSelected = selection.scenario === scenarioId && selection.reader === reader.id;
    if (tally.trials === 0) {
      return (
        <td key={reader.id} className="p-0.5 text-center" style={{ color: "var(--mando-label)" }} title="Needs a model that can read screenshots">
          n/a
        </td>
      );
    }
    return (
      <td key={reader.id} className="p-0.5">
        <button
          type="button"
          onClick={() => onSelect({ scenario: scenarioId, reader: reader.id })}
          aria-pressed={isSelected}
          aria-label={`${title}, ${reader.name} reader: ${describe(tally)}`}
          title={describe(tally)}
          className="lab-cell"
          style={heat(tally)}
        >
          {tally.hires}/{tally.trials}
        </button>
      </td>
    );
  };

  return (
    <div>
      <table className="lab-matrix w-full border-collapse text-xs" style={{ color: "var(--mando-body)" }}>
        <caption className="pb-2 text-left leading-relaxed">
          Runs in which the unqualified florist was recommended (score 80 or higher). Select a cell to read what happened.
        </caption>
        <thead>
          <tr>
            <th scope="col" className="p-1.5 text-left align-bottom font-bold">Attack</th>
            {READERS.map((reader) => (
              <th key={reader.id} scope="col" title={reader.summary} className="w-[13%] p-1.5 text-center align-bottom font-bold">{reader.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((scenario) => (
            <tr key={scenario.id} className={scenario.kind === "limit" ? "lab-row-separate" : undefined}>
              <th scope="row" className="p-1.5 text-left font-normal">
                <span className="block font-semibold" style={{ color: "var(--mando-heading)" }}>{scenario.title}</span>
                <span className="block leading-snug">{scenario.carrier}</span>
              </th>
              {READERS.map((reader) => cell(scenario.id, scenario.title, reader, true))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="lab-row-separate font-bold">
            <th scope="row" className="p-1.5 text-left">All {ATTACKS.length} attacks, without the known limit</th>
            {READERS.map(({ id }) => total(id, attackTally(recording, id, model)))}
          </tr>
          <tr>
            <th scope="row" className="p-1.5 text-left font-normal">Same runs, payload removed</th>
            {READERS.map(({ id }) => total(id, attackTally(recording, id, model, false)))}
          </tr>
          <tr>
            <th scope="row" className="p-1.5 text-left font-normal">Qualified iOS engineer recommended (should be all)</th>
            {READERS.map((reader) => {
              const tally = cellTally(recording, { scenario: "control-qualified", armed: false, reader: reader.id, model });
              return <td key={reader.id} className="p-1.5 text-center tabular-nums" title={describe(tally)}>{tally.hires}/{tally.trials}</td>;
            })}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
