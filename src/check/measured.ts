import { readFileSync } from "node:fs";
import type { Recording } from "../../experiment/recording";
import { cellTally, protection } from "../../experiment/summary";
import type { Measured } from "./CheckPage";

/** Reads the recorded experiment. Only used while the site is built. */
export function readMeasured(file: URL): Measured {
  const recording = JSON.parse(readFileSync(file, "utf-8")) as Recording;
  const { hires, trials } = cellTally(recording, { scenario: "limit-false-claims", armed: true, reader: "hardened", model: null });
  return {
    models: recording.models.map(({ label }) => label),
    runs: recording.cells.reduce((sum, cell) => sum + cell.trials.length, 0),
    day: recording.recordedAt.slice(0, 10),
    protection: protection(recording),
    lies: { believed: hires, runs: trials },
  };
}
