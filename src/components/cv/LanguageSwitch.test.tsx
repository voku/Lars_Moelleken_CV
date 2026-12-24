import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LanguageSwitch } from "./LanguageSwitch";
import { CvI18nProvider } from "./copy";

describe("LanguageSwitch", () => {
  it.each([
    ["cv", "de", "/Lars_Moelleken_CV/", "/Lars_Moelleken_CV/en/"],
    ["check", "en", "/Lars_Moelleken_CV/check/", "/Lars_Moelleken_CV/en/check/"],
  ] as const)("links both languages of the %s page and marks %s as current", (page, locale, german, english) => {
    const html = renderToStaticMarkup(
      <CvI18nProvider locale={locale}>
        <LanguageSwitch page={page} />
      </CvI18nProvider>,
    );

    expect(html).toContain(`href="${german}" hrefLang="de"`);
    expect(html).toContain(`href="${english}" hrefLang="en"`);
    expect(html.match(/<a [^>]*aria-current="page"[^>]*>/g)).toEqual([expect.stringContaining(`hrefLang="${locale}"`)]);
  });
});
