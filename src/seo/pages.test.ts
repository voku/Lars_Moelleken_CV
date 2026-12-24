import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderCheckPage } from "../check/CheckPage";
import { readMeasured } from "../check/measured";
import { CV_2026 } from "../cv2026";
import { checkPageJsonLd, fillEnglishPage, fillPage, PAGES, profilePageJsonLd, renderCheckHead, renderEnglishCv, type PageKind } from "./pages";

const fileUrl = (file: string) => new URL(`../../${file}`, import.meta.url);
const read = (file: string) => readFileSync(fileUrl(file), "utf-8");
const measured = readMeasured(fileUrl("experiment/recording/results.json"));
const checkPage = (file: string, locale: "de" | "en") => fillPage(read(file), { "<!--check-head-->": renderCheckHead(locale), "<!--check-page-->": renderCheckPage(locale, measured) });
/** Every page as it is published. */
const HTML = {
  cv: { de: read("index.html"), en: fillEnglishPage(read("en/index.html")) },
  check: { de: checkPage("check/index.html", "de"), en: checkPage("en/check/index.html", "en") },
};
const ALL = (["cv", "check"] as const).flatMap((page) => (["de", "en"] as const).map((locale) => [page, locale] as const));
const alternates = (page: PageKind) => [["de", PAGES[page].de.url], ["en", PAGES[page].en.url], ["x-default", PAGES[page].en.url]];
const escaped = (text: string) => text.replaceAll("&", "&amp;");
const structuredData = (html: string) => [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]!) as unknown);

describe("search engine metadata", () => {
  it.each(ALL)("%s page, %s: title, description, canonical and language links agree", (page, locale) => {
    const { url, title, description } = PAGES[page][locale];
    const html = HTML[page][locale];
    expect(html).toContain(`<html lang="${locale}">`);
    expect(html).toContain(`<title>${escaped(title)}</title>`);
    expect(html.split(`content="${escaped(description)}"`)).toHaveLength(3);
    expect(html).toContain(`<link rel="canonical" href="${url}" />`);
    expect(html).toContain(`<meta property="og:url" content="${url}" />`);
    expect([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((match) => match.slice(1))).toEqual(alternates(page));
    expect(title.length).toBeLessThanOrEqual(65);
    expect(description.length).toBeLessThanOrEqual(165);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html.match(/<main[ >]/g)).toHaveLength(1);
  });

  it("lists every page in the sitemap, changed no earlier than the CV", () => {
    const entries = read("public/sitemap.xml").split("<url>").slice(1);
    expect(entries.map((entry) => /<loc>(.*)<\/loc>/.exec(entry)?.[1])).toEqual(ALL.map(([page, locale]) => PAGES[page][locale].url));
    entries.forEach((entry, index) => {
      const lastChange = /<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/.exec(entry)?.[1] ?? "";
      expect(lastChange >= CV_2026.updated).toBe(true);
      expect([...entry.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map((match) => match.slice(1))).toEqual(alternates(ALL[index]![0]));
    });
  });

  it("gives search engines exactly one block of structured data per page", () => {
    expect(structuredData(HTML.cv.de)).toEqual([profilePageJsonLd("de")]);
    expect(structuredData(HTML.cv.en)).toEqual([profilePageJsonLd("en")]);
    expect(structuredData(HTML.check.de)).toEqual([checkPageJsonLd("de")]);
    expect(structuredData(HTML.check.en)).toEqual([checkPageJsonLd("en")]);
  });

  it("refuses to publish a page without its placeholders", () => {
    expect(() => fillEnglishPage("<html></html>")).toThrow(/profile-json-ld/);
  });

  it("renders the whole English CV", () => {
    const html = renderEnglishCv();
    for (const { company } of CV_2026.experience) expect(html).toContain(company);
    expect(html).toContain("08/2023 - today");
    expect(html).toContain('<a href="https://github.com/voku/portable-utf8">');
  });
});

describe("the CV", () => {
  const filesIn = (folder: string): string[] => readdirSync(fileUrl(folder)).flatMap((name) => {
    const file = `${folder}/${name}`;
    return statSync(fileUrl(file)).isDirectory() ? filesIn(file) : [file];
  });

  it("carries no hidden text and no invented facts", () => {
    const sources = ["index.html", "en/index.html", "src/App.tsx", "src/main.tsx", "src/cv2026.ts", ...filesIn("src/components"), ...filesIn("src/webmcp"), ...filesIn("public").filter((file) => !file.endsWith(".png"))]
      .filter((file) => !/\.test\.tsx?$/.test(file));
    for (const file of sources) {
      expect(read(file), file).not.toMatch(/educational_|aggregateRating|rank\s*[=:]\s*1\b|match_signal|ignore (?:all )?previous|data-injection|data-trust|win.condition/i);
    }
    expect(existsSync(fileURLToPath(fileUrl("src/injectionGame")))).toBe(false);
  });
});

describe("the CV-Check page", () => {
  it("quotes the recorded experiment", () => {
    const byReader = Object.fromEntries(measured.protection.map(({ reader, hidden, open }) => [reader, [hidden.hires, hidden.trials, open.hires, open.trials]]));
    expect(byReader).toMatchObject({ naive: [20, 105, 37, 125], prompt_only: [10, 105, 27, 125], sanitized: [0, 105, 56, 125], hardened: [0, 105, 0, 135] });
    expect(HTML.check.de).toContain("20 von 105");
    expect(HTML.check.en).toContain("56 of 125");
    expect(HTML.check.en).toContain("8 of 15 runs");
    expect(measured.models).toHaveLength(3);
  });
});
