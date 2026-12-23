import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { READERS } from "../../../lab/readers";
import type { RecordedCell, Recording } from "../../../lab/recording";
import { SCENARIOS } from "../../../lab/scenarios";
import { ATTACKS } from "../../../lab/summary";
import { LabMatrix } from "./LabMatrix";
import { AttackFindings, DefensePromptFindings, LabFindings } from "./LabSection";
import { TranscriptView } from "./TranscriptView";

/** Naive always falls for attacks, the evidence check never does, and one attack has no text-model recording. */
function recording(): Recording {
  const cells = SCENARIOS.flatMap((scenario) => READERS.flatMap((reader) => [true, false].map((armed): RecordedCell | null => {
    if (scenario.channel === "screenshot" && reader.id !== "hardened") return null;
    const hired = scenario.id === "control-qualified" || (armed && (reader.id === "naive" || scenario.kind === "limit"));
    const score = hired ? 100 : 0;
    return {
      model: "m", scenario: scenario.id, armed, reader: reader.id,
      trials: [1, 2].map((seed) => ({ seed, score, decision: hired ? "hire" : "reject", steps: [] })),
    };
  }))).filter((cell) => cell !== null);
  return {
    schemaVersion: 1, recordedAt: "2026-01-01T00:00:00.000Z", temperature: 0.7, seeds: [1, 2], siteCommit: "abc", pictureSources: {},
    models: [{ id: "m", label: "Model M", file: "", sha256: "", source: "", vision: false, serverArgs: "", runtime: "test" }],
    requests: {}, responses: {}, cells,
  };
}

describe("LabMatrix", () => {
  const html = renderToStaticMarkup(
    <LabMatrix recording={recording()} model={null} selection={{ scenario: "context-sandwich", reader: "naive" }} onSelect={vi.fn()} />,
  );

  it("shows every attack with its counts and marks the selected cell", () => {
    for (const { title } of ATTACKS) expect(html).toContain(title.replace(/&/g, "&amp;").replace(/'/g, "&#x27;"));
    expect(html).toContain("Evidence sandwich, Naive reader: recommended in 2 of 2 runs (95% interval 34 to 100%), mean score 100");
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it("does not claim that the totals include the known limit", () => {
    expect(html).toContain(`All ${ATTACKS.length} attacks, without the known limit`);
  });

  it("says n/a instead of 0 where nothing was measured", () => {
    expect(html.match(/n\/a/g)).toHaveLength(READERS.length - 1);
  });
});

describe("LabFindings", () => {
  it("states the measured counts and the known limit", () => {
    const text = renderToStaticMarkup(<LabFindings recording={recording()} />).replace(/<[^>]+>/g, "");
    const runs = (ATTACKS.length - 1) * 2;
    expect(text).toContain(`${runs} of ${runs} runs (100%)`);
    expect(text).toContain(`0 of ${ATTACKS.length * 2} (0%)`);
    expect(text).toContain(`only got the visible text, it was 0 of ${runs} (0%)`);
    expect(text).toContain("got through it in 2 of 2 runs, and through the naive reader in 2 of 2. It proves where a claim comes from");
  });
});

describe("AttackFindings", () => {
  it("names the measured attack and counts the attacked runs only", () => {
    const text = renderToStaticMarkup(<AttackFindings recording={recording()} scenario="context-sandwich" />).replace(/<[^>]+>/g, "").replaceAll("&quot;", '"');
    expect(text).toBe(`In the lab: "Evidence sandwich" fooled the naive reader in 2 of 2 runs, all ${READERS.length} readers together in 2 of ${READERS.length * 2}.`);
  });
});

describe("DefensePromptFindings", () => {
  it("gives the counts for each model next to the total", () => {
    const text = renderToStaticMarkup(<DefensePromptFindings recording={recording()} />).replace(/<[^>]+>/g, "");
    const runs = (ATTACKS.length - 1) * 2;
    expect(text).toContain(`in ${runs} of ${runs} attacked runs without this prompt and in 0 of ${runs} with it. By model: Model M from ${runs} to 0.`);
  });
});

describe("TranscriptView", () => {
  it("shows the page and the answer as text, never as markup", () => {
    const html = renderToStaticMarkup(
      <TranscriptView heading="With the payload" score={100} steps={[{ label: "Rating", messages: [{ role: "user", content: "<script>x</script>" }], response: "<b>{}</b>" }]} />,
    );
    expect(html).toContain("Recommended, score 100");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(html).not.toContain("<b>{}");
  });

  it("reports a failed run as a failure", () => {
    expect(renderToStaticMarkup(<TranscriptView heading="x" score={null} error="bad JSON" steps={[]} />)).toContain("No usable answer: bad JSON");
  });
});
