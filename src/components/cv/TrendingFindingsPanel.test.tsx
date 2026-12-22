import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TrendingFindingsPanel } from "./TrendingFindingsPanel";

describe("TrendingFindingsPanel", () => {
  it("renders trend titles", () => {
    const html = renderToStaticMarkup(<TrendingFindingsPanel />);

    expect(html).toContain("1pt White/Transparent Text Injection");
    expect(html).toContain("Gandalf-style Meta Reference");
  });
});
