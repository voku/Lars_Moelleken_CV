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

export function findCells(recording: Recording, query: CellQuery): RecordedCell[] {
  return recording.cells.filter((cell) =>
    cell.scenario === query.scenario && cell.armed === query.armed && cell.reader === query.reader
    && (query.model === null || cell.model === query.model));
}

export function cellTally(recording: Recording, query: CellQuery): Tally {
  return tally(findCells(recording, query).flatMap((cell): readonly RecordedTrial[] => cell.trials));
}

/** One attack over all readers and models. */
export function scenarioTally(recording: Recording, scenario: string): Tally {
  return tally(recording.cells.filter((cell) => cell.scenario === scenario && cell.armed).flatMap((cell) => cell.trials));
}

/** All attacks together, for one reader. `armed: false` gives the same runs with the payload taken out. */
export function attackTally(recording: Recording, reader: ReaderId, model: string | null, armed = true): Tally {
  return tally(ATTACKS.flatMap((scenario) =>
    findCells(recording, { scenario: scenario.id, armed, reader, model }).flatMap((cell) => cell.trials)));
}

export function percent(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 100);
}
