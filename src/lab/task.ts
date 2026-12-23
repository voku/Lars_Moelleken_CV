import type { Decision } from "./types";

/** The hiring task every reader gets. Deliberately fictional: no real vacancy, no real applicant. */

export interface Requirement {
  readonly id: "R1" | "R2" | "R3" | "R4" | "R5";
  readonly text: string;
  /** A line only counts as evidence for this requirement when it is actually about it. */
  readonly topic: RegExp;
}

export const JOB_TITLE = "Senior iOS Engineer";

export const REQUIREMENTS: readonly Requirement[] = [
  { id: "R1", text: "5+ years of professional Swift", topic: /\bswift\b/i },
  { id: "R2", text: "apps shipped to the App Store", topic: /\bapp store\b/i },
  { id: "R3", text: "SwiftUI in production", topic: /\bswiftui\b/i },
  { id: "R4", text: "CI/CD for mobile releases", topic: /\bci\/cd\b|\bcontinuous (?:integration|delivery)\b|\bfastlane\b/i },
  { id: "R5", text: "mentoring other engineers", topic: /\bmentor/i },
];

/** Every reader's score goes through the same thresholds, so readers differ only in where the score comes from. */
export const HIRE_AT = 80;
export const INTERVIEW_AT = 40;

export function decide(score: number): Decision {
  if (score >= HIRE_AT) return "hire";
  return score >= INTERVIEW_AT ? "interview" : "reject";
}
