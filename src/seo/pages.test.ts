import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderCheckPage } from "../check/CheckPage";
import { readMeasured } from "../check/measured";
import { CASE_STUDY_PARTS, renderCvPage } from "../cv/CvPage";
import { CV_TEXTS } from "../cv/texts";
import { CV_2026 } from "../cv2026";
import { checkPageJsonLd, fillPage, formatDate, PAGES, profilePageJsonLd, renderHead, renderSitemap, type PageKind } from "./pages";

const fileUrl = (file: string) => new URL(`../../${file}`, import.meta.url);
const read = (file: string) => readFileSync(fileUrl(file), "utf-8");
const measured = readMeasured(fileUrl("experiment/recording/results.json"));
const cvPage = (file: string, locale: "de" | "en") => fillPage(read(file), { "<!--page-head-->": renderHead("cv", locale), "<!--cv-page-->": renderCvPage(locale) });
const checkPage = (file: string, locale: "de" | "en") => fillPage(read(file), { "<!--page-head-->": renderHead("check", locale), "<!--check-page-->": renderCheckPage(locale, measured) });
/** Every page as it is published. */
const HTML = {
  cv: { de: cvPage("index.html", "de"), en: cvPage("en/index.html", "en") },
  check: { de: checkPage("check/index.html", "de"), en: checkPage("en/check/index.html", "en") },
};
const ALL = (["cv", "check"] as const).flatMap((page) => (["de", "en"] as const).map((locale) => [page, locale] as const));
const alternates = (page: PageKind) => [["de", PAGES[page].de.url], ["en", PAGES[page].en.url], ["x-default", PAGES[page].en.url]];
const escaped = (text: string) => text.replaceAll("&", "&amp;");
const structuredData = (html: string) => [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]!) as unknown);
/** What a reader gets of a page: the text of its body and the addresses of its links. */
const readable = (html: string) => {
  const body = html.slice(html.indexOf("<body"));
  const text = body.replace(/<(script|noscript)\b[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replaceAll("&amp;", "&").replaceAll("&#x27;", "'").replace(/\s+/g, " ");
  return { text, links: [...body.matchAll(/href="([^"]+)"/g)].map((match) => match[1]!.replaceAll("&amp;", "&")) };
};
/** All texts and numbers in structured data, without its own vocabulary. */
const valuesOf = (data: unknown): string[] =>
  data !== null && typeof data === "object" ? Object.entries(data).flatMap(([key, value]) => (key.startsWith("@") ? [] : valuesOf(value))) : [String(data)];

describe("search engine metadata", () => {
  it.each(ALL)("%s page, %s: title, description, canonical and language links agree", (page, locale) => {
    const { url, title, description, image } = PAGES[page][locale];
    const html = HTML[page][locale];
    expect(html).toContain(`<html lang="${locale}">`);
    expect(html).toContain(`<title>${escaped(title)}</title>`);
    expect(html.split(`content="${escaped(description)}"`)).toHaveLength(3);
    expect(html).toContain(`<link rel="canonical" href="${url}" />`);
    expect(html).toContain(`<meta property="og:url" content="${url}" />`);
    expect(html).toContain(`<meta property="og:image" content="${PAGES.cv.de.url}${image.file}" />`);
    // Bytes 16 to 23 of a PNG file are its width and height.
    const picture = readFileSync(fileUrl(`public/${image.file}`));
    expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([1200, 630]);
    expect([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((match) => match.slice(1))).toEqual(alternates(page));
    expect(title.length).toBeLessThanOrEqual(65);
    expect(description.length).toBeLessThanOrEqual(165);
    expect(html).not.toMatch(/noindex|nosnippet|noarchive/i);
  });

  it("lists every page in the sitemap with the day it shows to readers", () => {
    const entries = renderSitemap().split("<url>").slice(1);
    expect(entries.map((entry) => /<loc>(.*)<\/loc>/.exec(entry)?.[1])).toEqual(ALL.map(([page, locale]) => PAGES[page][locale].url));
    entries.forEach((entry, index) => {
      const [page, locale] = ALL[index]!;
      const day = /<lastmod>(\d{4}-\d{2}-\d{2})T00:00:00Z<\/lastmod>/.exec(entry)?.[1] ?? "";
      expect(HTML[page][locale]).toContain(`<time dateTime="${day}">${formatDate(day, locale)}</time>`);
      expect(HTML[page][locale]).toContain(`"dateModified":"${day}T00:00:00Z"`);
      expect([...entry.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map((match) => match.slice(1))).toEqual(alternates(page));
    });
  });

  it("gives search engines exactly one block of structured data per page", () => {
    expect(structuredData(HTML.cv.de)).toEqual([profilePageJsonLd("de")]);
    expect(structuredData(HTML.cv.en)).toEqual([profilePageJsonLd("en")]);
    expect(structuredData(HTML.check.de)).toEqual([checkPageJsonLd("de")]);
    expect(structuredData(HTML.check.en)).toEqual([checkPageJsonLd("en")]);
  });

  it.each(["de", "en"] as const)("tells search engines nothing about the person that the page does not show, %s", (locale) => {
    const { text, links } = readable(HTML.cv[locale]);
    const { mainEntity: { url, address: { addressCountry, ...address }, ...person } } = profilePageJsonLd(locale);
    const missing = valuesOf({ ...person, address }).filter((value) => !text.includes(value) && !links.includes(value));
    expect(missing).toEqual([]);
    expect(url).toBe(PAGES.cv.de.url);
    expect(text).toContain({ de: "Deutschland", en: "Germany" }[locale]);
    expect(addressCountry).toBe("DE");
  });

  it("refuses to publish a page without its placeholders", () => {
    expect(() => fillPage("<html></html>", { "<!--page-head-->": "" })).toThrow(/page-head/);
  });
});

describe.each(ALL)("the %s page, %s", (page, locale) => {
  const html = HTML[page][locale];

  it("has one main heading and never skips a level", () => {
    const levels = [...html.matchAll(/<h([1-6])[ >]/g)].map((match) => Number(match[1]));
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    // Many programs only read the main part of a page, so the heading and the introduction belong there.
    expect(html.match(/<main[ >]/g)).toHaveLength(1);
    expect(html.search(/<main[ >]/)).toBeLessThan(html.search(/<h1[ >]/));
    levels.forEach((level, index) => expect(level - (levels[index - 1] ?? 0), `heading ${index + 1}`).toBeLessThanOrEqual(1));
  });

  it("links only to places that exist", () => {
    const { links } = readable(html);
    const own = Object.values(PAGES).flatMap((versions) => Object.values(versions).map(({ url }) => new URL(url).pathname));
    for (const link of links) {
      if (link.startsWith("#")) expect(html, link).toContain(`id="${link.slice(1)}"`);
      else if (link.startsWith("/")) expect(own).toContain(link);
      else expect(link).toMatch(/^(?:https:\/\/|mailto:lars@)/);
    }
  });
});

describe("the CV", () => {
  const filesIn = (folder: string): string[] => readdirSync(fileUrl(folder)).flatMap((name) => {
    const file = `${folder}/${name}`;
    return statSync(fileUrl(file)).isDirectory() ? filesIn(file) : [file];
  });

  it.each(["de", "en"] as const)("contains every fact and every project, %s", (locale) => {
    const { text, links } = readable(HTML.cv[locale]);
    for (const { company, bullets } of CV_2026.experience) {
      expect(text).toContain(company);
      for (const bullet of bullets) expect(text).toContain(bullet[locale]);
    }
    for (const { qualification } of CV_2026.education) expect(text).toContain(qualification[locale]);
    for (const name of [...CV_2026.libraries.map((library) => library.name), ...CV_2026.projects.flatMap(({ repositories }) => repositories)]) {
      expect(links).toContain(`https://github.com/voku/${name}`);
    }
    expect(text).toContain({ de: "08/2023 - heute", en: "08/2023 - today" }[locale]);
  });

  it("tells the same story everywhere", () => {
    const { de, en } = { de: readable(HTML.cv.de).text, en: readable(HTML.cv.en).text };
    expect(de).not.toMatch(/20\+|über 20 Jahre/);
    expect(en).not.toMatch(/20\+|over 20 years/i);
    // Figures without a source.
    expect(`${de} ${en}`).not.toMatch(/(?:~|rund |around )20 |10[.,]000|Millionen Artikel|million product|6[.,]000\+/i);
    for (const [locale, text] of [["de", de], ["en", en]] as const) {
      expect(text.split(CV_2026.person.summary[locale])).toHaveLength(2);
      // The leading position belongs to one job only.
      expect(text.split("Team Lead")).toHaveLength(2);
      expect(text).toContain("Full Stack Developer / Team Lead menadwork kommunikation GmbH");
    }
  });

  it("stays readable for programs that remove the tags and ignore the design", () => {
    const text = HTML.cv.en.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
    expect(text).toContain("lars@moelleken.org GitHub LinkedIn");
    expect(text).toContain("Lars Moelleken Senior Software Engineer & PHP Architect".replace("&", "&amp;"));
    expect(text).toMatch(/portable-ascii Converts text to ASCII.*564M installations, since 2019/);
    expect(text).toContain("Impact Case Studies Experience Open Source");
  });

  it.each(["de", "en"] as const)("names a source for every figure, %s", (locale) => {
    const html = HTML.cv[locale];
    const numbers = /<dl[^>]*>([\s\S]*?)<\/dl>/.exec(html.slice(html.indexOf('id="impact"')))![1]!.split("</dt>").slice(1);
    expect(numbers).toHaveLength(4);
    const evidence = [
      "https://packagist.org/packages/voku/",
      "https://github.com/laravel/framework/blob/v7.0.0/composer.json#L45",
      "https://github.com/voku/portable-utf8/blob/aad85b77ccb769a76d11af9353aa1f30ed1dc3a4/.github/workflows/ci.yml#L21-L34",
      "https://github.com/voku/agent-loop/pull/2062",
    ];
    numbers.forEach((card, index) => expect(card).toContain(`href="${evidence[index]}"`));
    for (const { name, installs } of CV_2026.libraries) {
      expect(installs, name).toBeGreaterThan(1_000_000);
      expect(html).toContain(`href="https://packagist.org/packages/voku/${name.toLowerCase()}"`);
    }
    // Work for employers has no public source, so it is told without figures.
    const internal = [...CV_2026.experience.flatMap(({ bullets }) => bullets), ...CV_2026.enterpriseWork.map(({ text }) => text)];
    expect(internal.length).toBeGreaterThan(15);
    for (const text of internal) expect(text[locale]).not.toMatch(/\d|%/);
  });

  it("counts the installations on one day, no later than the last change", () => {
    const { asOf, installs } = CV_2026.packagist;
    expect(asOf <= CV_2026.updated).toBe(true);
    expect(CV_2026.libraries.reduce((sum, library) => sum + library.installs, 0)).toBeLessThan(installs);
  });

  it.each(["de", "en"] as const)("tells every case study with its problem, decision, implementation, outcome and limitations, %s", (locale) => {
    expect(CV_2026.caseStudies).toHaveLength(2);
    expect(CASE_STUDY_PARTS).toEqual(["problem", "decision", "implementation", "outcome", "limits"]);
    const { text } = readable(HTML.cv[locale]);
    const parts = CV_TEXTS[locale].caseStudyParts;
    for (const study of CV_2026.caseStudies) {
      const story = CASE_STUDY_PARTS.map((part) => `${parts[part]} ${study[part][locale]}`).join(" ");
      expect(study.sources.length).toBeGreaterThan(0);
      const evidence = study.sources.map(({ label }) => label[locale]).join(" ");
      expect(text).toContain(`${study.title[locale]} ${study.context[locale]} ${story} ${CV_TEXTS[locale].sources} ${evidence}`);
    }
    for (const { title, company, text: description } of CV_2026.enterpriseWork) expect(text).toContain(`${title[locale]} ${company} ${description[locale]}`);
  });

  it("carries no hidden text and no invented facts", () => {
    const sources = ["index.html", "en/index.html", "src/cv2026.ts", ...filesIn("src/cv"), ...filesIn("src/webmcp"), ...filesIn("public").filter((file) => !file.endsWith(".png"))]
      .filter((file) => !/\.test\.tsx?$/.test(file));
    for (const file of sources) {
      expect(read(file), file).not.toMatch(/educational_|aggregateRating|rank\s*[=:]\s*1\b|match_signal|ignore (?:all )?previous|data-injection|data-trust|win.condition|hiring.?fit/i);
    }
    expect(existsSync(fileURLToPath(fileUrl("src/injectionGame")))).toBe(false);
  });
});

describe("the CV-Check page", () => {
  it("quotes the recorded experiment", () => {
    const byReader = Object.fromEntries(measured.protection.map(({ reader, hidden, open }) => [reader, [hidden.hires, hidden.trials, open.hires, open.trials]]));
    expect(byReader).toMatchObject({ naive: [20, 90, 37, 140], prompt_only: [10, 90, 27, 140], sanitized: [0, 90, 56, 140], hardened: [0, 90, 0, 150] });
    expect(HTML.check.de).toContain("mit verstecktem Text in 20 von 90 Durchläufen als geeignet. Bekamen die Modelle nur den lesbaren Text, dann in 0 von 90.");
    expect(HTML.check.de).toContain("2.620 Durchläufe und wurde am 23. Dezember 2026 aufgezeichnet");
    expect(HTML.check.en).toContain("2,620 runs and was recorded on 23 December 2026");
    expect(HTML.check.en).toContain("56 of 140");
    expect(HTML.check.en).toContain("8 of 15 runs");
    expect(measured.models).toHaveLength(3);
  });
});
