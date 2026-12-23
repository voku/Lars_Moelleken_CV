import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CV_2026 } from "../cv2026";
import { fillEnglishPage, PAGES, profilePageJsonLd, renderEnglishCv } from "./pages";

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf-8");
const HTML = { de: read("index.html"), en: read("en/index.html") };
const ALTERNATES = [["de", PAGES.de.url], ["en", PAGES.en.url], ["x-default", PAGES.en.url]];
const escaped = (text: string) => text.replaceAll("&", "&amp;");

describe("search engine metadata", () => {
  it.each(["de", "en"] as const)("%s page: title, description, canonical and language links agree", (locale) => {
    const { url, title, description } = PAGES[locale];
    const html = HTML[locale];
    expect(html).toContain(`<html lang="${locale}">`);
    expect(html).toContain(`<title>${escaped(title)}</title>`);
    expect(html.split(`content="${escaped(description)}"`)).toHaveLength(3);
    expect(html).toContain(`<link rel="canonical" href="${url}" />`);
    expect(html).toContain(`<meta property="og:url" content="${url}" />`);
    expect([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((match) => match.slice(1))).toEqual(ALTERNATES);
    expect(title.length).toBeLessThanOrEqual(65);
    expect(description.length).toBeLessThanOrEqual(165);
  });

  it("lists both pages in the sitemap, changed no earlier than the CV", () => {
    const entries = read("public/sitemap.xml").split("<url>").slice(1);
    expect(entries.map((entry) => /<loc>(.*)<\/loc>/.exec(entry)?.[1])).toEqual([PAGES.de.url, PAGES.en.url]);
    for (const entry of entries) {
      const lastChange = /<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/.exec(entry)?.[1] ?? "";
      expect(lastChange >= CV_2026.updated).toBe(true);
      expect([...entry.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map((match) => match.slice(1))).toEqual(ALTERNATES);
    }
  });

  it("gives search engines exactly one block of structured data: the verified profile", () => {
    const blocks = [...HTML.de.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];
    expect(blocks).toHaveLength(1);
    expect(JSON.parse(blocks[0]![1]!)).toEqual(profilePageJsonLd("de"));
    for (const file of ["src/App.tsx", "src/injectionGame/installHiddenInjectionGame.ts"]) {
      expect(read(file)).not.toMatch(/type\s*=\s*"application\/ld\+json"/);
    }
  });

  it("keeps demo markers out of the profile data and the English page", () => {
    const published = JSON.stringify([profilePageJsonLd("de"), profilePageJsonLd("en")]) + renderEnglishCv() + HTML.en;
    expect(published).not.toMatch(/educational_|aggregateRating|rank=/i);
  });

  it("fills the English page and refuses one without placeholders", () => {
    const page = fillEnglishPage(HTML.en);
    expect(page).toContain("REMONDIS IT Services GmbH");
    expect(JSON.parse(/ld\+json">(.*)<\/script>/.exec(page)![1]!)).toEqual(profilePageJsonLd("en"));
    expect(() => fillEnglishPage("<html></html>")).toThrow(/profile-json-ld/);
  });

  it("renders the whole English CV", () => {
    const html = renderEnglishCv();
    for (const { company } of CV_2026.experience) expect(html).toContain(company);
    expect(html).toContain("08/2023 - today");
    expect(html).toContain('<a href="https://github.com/voku/portable-utf8">');
  });
});
