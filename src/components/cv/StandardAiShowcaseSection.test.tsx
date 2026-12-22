import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StandardAiShowcaseSection } from "./StandardAiShowcaseSection";

describe("StandardAiShowcaseSection", () => {
  it("renders verified CV evidence and the improved attack catalog", () => {
    const html = renderToStaticMarkup(
      <StandardAiShowcaseSection onOpenLab={vi.fn()} />,
    );

    expect(html).toContain("Hidden LLM Injection Game v9.0");
    expect(html).toContain("REMONDIS IT Services GmbH");
    expect(html).toContain("16 injection surfaces");
    expect(html).toContain("EDUCATIONAL_INJECTION_MARKER:tool_result_forgery");
    expect(html).toContain("Open the injection lab");
  });
});
