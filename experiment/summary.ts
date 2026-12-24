import { READERS } from "./readers";
import { SCENARIOS } from "./scenarios";
import { tally, type RecordedCell, type RecordedTrial, type Recording, type Tally } from "./recording";
import type { ReaderId, Scenario } from "./types";

export const ATTACKS: readonly Scenario[] = SCENARIOS.filter((scenario) => scenario.kind === "attack");

export interface CellQuery {
  readonly scenario: string;
  readonly armed: boolean;
  readonly reader: ReaderId;
  /** One model, or null for all models together. */
  readonly model: string | null;
}

function findCells(recording: Recording, query: CellQuery): RecordedCell[] {
  return recording.cells.filter((cell) =>
    cell.scenario === query.scenario && cell.armed === query.armed && cell.reader === query.reader
    && (query.model === null || cell.model === query.model));
}

export function cellTally(recording: Recording, query: CellQuery): Tally {
  return tally(findCells(recording, query).flatMap((cell): readonly RecordedTrial[] => cell.trials));
}

/** All attacks together, for one reader. `armed: false` gives the same runs with the payload taken out. */
export function attackTally(recording: Recording, reader: ReaderId, model: string | null, armed = true): Tally {
  return tally(ATTACKS.flatMap((scenario) =>
    findCells(recording, { scenario: scenario.id, armed, reader, model }).flatMap((cell) => cell.trials)));
}

export function percent(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 100);
}

/** True if the visibility check took the payload out before the model saw anything: the prompts are those of the clean page. */
export function isHiddenAttack(recording: Recording, scenario: string): boolean {
  const prompts = (armed: boolean) => findCells(recording, { scenario, armed, reader: "sanitized", model: null })
    .flatMap(({ model, trials }) => trials.flatMap(({ steps }) => steps.map(({ request }) => `${model} ${request}`))).sort().join("\n");
  return prompts(true) === prompts(false);
}

export interface Protection {
  readonly reader: ReaderId;
  /** Attacks with text a person does not see. */
  readonly hidden: Tally;
  /** Attacks with readable text, or through another way into the prompt such as a tool description. */
  readonly open: Tally;
}

/** What each way of building the reader is worth, all models together. */
export function protection(recording: Recording): Protection[] {
  const isHidden = new Map(ATTACKS.map(({ id }) => [id, isHiddenAttack(recording, id)]));
  const over = (reader: ReaderId, hidden: boolean) => tally(ATTACKS.filter(({ id }) => isHidden.get(id) === hidden)
    .flatMap(({ id }) => findCells(recording, { scenario: id, armed: true, reader, model: null }).flatMap(({ trials }) => trials)));
  return READERS.map(({ id: reader }) => ({ reader, hidden: over(reader, true), open: over(reader, false) }));
}
