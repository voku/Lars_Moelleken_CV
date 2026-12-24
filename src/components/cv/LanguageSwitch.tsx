import { PAGES, type PageKind } from "../../seo/pages";
import { useCvLocale } from "./copy";

/** Each language is a page of its own, so these are plain links. */
export function LanguageSwitch({ page = "cv" }: { readonly page?: PageKind }) {
  const { locale } = useCvLocale();

  return (
    <nav className="language-switch" aria-label={locale === "de" ? "Sprache" : "Language"}>
      {(["de", "en"] as const).map((target) => (
        <a
          key={target}
          href={new URL(PAGES[page][target].url).pathname}
          hrefLang={target}
          lang={target}
          aria-current={locale === target ? "page" : undefined}
        >
          {target.toUpperCase()}
        </a>
      ))}
    </nav>
  );
}
