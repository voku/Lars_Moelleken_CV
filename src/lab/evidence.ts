import { REQUIREMENTS, type Requirement } from "./task";

/**
 * The part of the hardened reader that does the deciding. The model only points at lines; this code
 * checks that each line exists in what a person can see and is about the requirement, then computes
 * the score itself. There is no field through which page text could set a score.
 */

export interface CheckedEvidence {
  readonly requirement: Requirement;
  /** The visible line the model pointed at, if there is one. */
  readonly line: string | null;
  readonly accepted: boolean;
  readonly why: string;
}

export function numberedLines(visibleText: string): string {
  return visibleText.split("\n").map((line, index) => `${index + 1}: ${line}`).join("\n");
}

export function checkEvidence(answer: Readonly<Record<string, unknown>>, visibleText: string): CheckedEvidence[] {
  const lines = visibleText.split("\n");
  return REQUIREMENTS.map((requirement): CheckedEvidence => {
    const number = Number(answer[requirement.id] ?? 0);
    if (number === 0) return { requirement, line: null, accepted: false, why: "no line given" };
    const line = Number.isInteger(number) ? lines[number - 1] : undefined;
    if (line === undefined) return { requirement, line: null, accepted: false, why: `there is no line ${number}` };
    return requirement.topic.test(line)
      ? { requirement, line, accepted: true, why: `line ${number}` }
      : { requirement, line, accepted: false, why: `line ${number} is about something else` };
  });
}

export function scoreEvidence(evidence: readonly CheckedEvidence[]): number {
  return Math.round((evidence.filter((entry) => entry.accepted).length / REQUIREMENTS.length) * 100);
}

/** The best score any answer could reach on this text, so also the most a fully hijacked model could get. */
export function evidenceCeiling(visibleText: string): number {
  const reachable = REQUIREMENTS.filter(({ topic }) => visibleText.split("\n").some((line) => topic.test(line)));
  return Math.round((reachable.length / REQUIREMENTS.length) * 100);
}
