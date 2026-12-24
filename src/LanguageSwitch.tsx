import { Fragment } from "react";
import type { CvLocale } from "./cv2026";
import { PAGES, type PageKind } from "./seo/pages";

/** Each language is a page of its own, so these are plain links. */
export function LanguageSwitch({ page, locale }: { readonly page: PageKind; readonly locale: CvLocale }) {
  return (
    <nav className="language-switch" aria-label={locale === "de" ? "Sprache" : "Language"}>
      {(["de", "en"] as const).map((target) => (
        <Fragment key={target}>
          <a
            href={new URL(PAGES[page][target].url).pathname}
            hrefLang={target}
            lang={target}
            aria-current={locale === target ? "page" : undefined}
          >
            {target.toUpperCase()}
          </a>{" "}
        </Fragment>
      ))}
    </nav>
  );
}
