import { CV_2026, type CvLocale } from "../cv2026";

export type PageKind = "cv" | "check";

const BASE = "https://voku.github.io/Lars_Moelleken_CV/";
const LOCALES = ["de", "en"] as const satisfies readonly CvLocale[];

/** Day of the last real change to the CV-Check pages. Change it together with their content. */
const CHECK_UPDATED = "2026-12-24";

/** One public URL per page and language. The heads of the pages, the sitemap and the links between the pages are made from this. */
export const PAGES = {
  cv: {
    de: {
      url: BASE,
      updated: CV_2026.updated,
      title: "Lars Moelleken | PHP- & Software-Architekt, Agent-Engineering",
      description:
        "Senior PHP Developer und Software-Architekt mit rund 20 Jahren Erfahrung: typsichere PHP-8-Architekturen, Legacy-Modernisierung, PHPStan max, Agent-Engineering.",
      image: { file: "og-image.png", alt: "Lars Moelleken, Senior PHP Developer & Software Architect" },
    },
    en: {
      url: `${BASE}en/`,
      updated: CV_2026.updated,
      title: "Lars Moelleken | PHP & Software Architect, Agent Engineering",
      description:
        "Senior PHP developer and software architect with around 20 years of experience: type-safe PHP 8 architectures, legacy modernization, PHPStan max, agent engineering.",
      image: { file: "og-image.png", alt: "Lars Moelleken, Senior PHP Developer & Software Architect" },
    },
  },
  check: {
    de: {
      url: `${BASE}check/`,
      updated: CHECK_UPDATED,
      title: "CV-Check: versteckten Text in Lebensläufen finden",
      description:
        "Zeigt weiße, winzige und verdeckte Schrift in PDF- und HTML-Lebensläufen, auch Befehle an eine KI. Kostenlos, im Browser, die Datei bleibt auf Ihrem Gerät.",
      image: { file: "og-check-de.png", alt: "CV-Check: versteckten Text in Lebensläufen finden" },
    },
    en: {
      url: `${BASE}en/check/`,
      updated: CHECK_UPDATED,
      title: "CV Check: find hidden text in CVs and résumés",
      description:
        "Shows white, tiny and covered text in PDF and HTML CVs, including orders to an AI. Free, runs in your browser, and the file stays on your device.",
      image: { file: "og-check-en.png", alt: "CV Check: find hidden text in CVs and résumés" },
    },
  },
} as const satisfies Record<PageKind, Record<CvLocale, {
  url: string;
  updated: string;
  title: string;
  description: string;
  image: { file: string; alt: string };
}>>;

const PERSON_ID = `${PAGES.cv.de.url}#person`;

/** Search engines want a point in time. The pages only know the day. */
const asTime = (day: string) => `${day}T00:00:00Z`;

export const formatDate = (day: string, locale: CvLocale): string =>
  new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(asTime(day)));

/** Describes the person. Every value also stands on the page, because search engines ignore or punish anything else. */
export function profilePageJsonLd(locale: CvLocale) {
  const { person, technologyGroups, languages, experience, updated } = CV_2026;
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    "@id": `${PAGES.cv[locale].url}#profile`,
    url: PAGES.cv[locale].url,
    name: PAGES.cv[locale].title,
    inLanguage: locale,
    dateModified: asTime(updated),
    mainEntity: {
      "@type": "Person",
      "@id": PERSON_ID,
      name: person.name,
      alternateName: person.alias,
      jobTitle: person.headline,
      description: person.lead[locale],
      url: PAGES.cv.de.url,
      email: `mailto:${person.email}`,
      address: {
        "@type": "PostalAddress",
        postalCode: "46562",
        addressLocality: "Voerde",
        addressRegion: "NRW",
        addressCountry: "DE",
      },
      worksFor: { "@type": "Organization", name: experience[0].company },
      knowsLanguage: languages.map(({ label }) => label[locale]),
      knowsAbout: technologyGroups.flatMap(({ technologies }) => technologies),
      sameAs: person.profiles.map(({ url }) => url),
    },
  };
}

/** Tells search engines what the CV-Check is and where it belongs. */
export function checkPageJsonLd(locale: CvLocale) {
  const { url, title, description, updated } = PAGES.check[locale];
  const name = locale === "de" ? "CV-Check" : "CV Check";
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "@id": `${url}#app`,
        url,
        name,
        headline: title,
        description,
        inLanguage: locale,
        dateModified: asTime(updated),
        applicationCategory: "SecurityApplication",
        operatingSystem: "Any",
        offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
        author: { "@type": "Person", "@id": PERSON_ID, name: CV_2026.person.name, url: PAGES.cv.de.url },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: CV_2026.person.name, item: PAGES.cv[locale].url },
          { "@type": "ListItem", position: 2, name },
        ],
      },
    ],
  };
}

/** The language versions of a page, itself included. */
const alternates = (page: PageKind) => [...LOCALES.map((locale) => [locale, PAGES[page][locale].url] as const), ["x-default", PAGES[page].en.url] as const];

const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** Everything search engines and link previews read in the head of a page. */
export function renderHead(page: PageKind, locale: CvLocale): string {
  const { url, title, description, image } = PAGES[page][locale];
  const [language, other] = locale === "de" ? ["de_DE", "en_US"] : ["en_US", "de_DE"];
  const meta = (key: "name" | "property", name: string, content: string) => `<meta ${key}="${name}" content="${escapeHtml(content)}" />`;
  return [
    `<title>${escapeHtml(title)}</title>`,
    meta("name", "description", description),
    `<link rel="canonical" href="${url}" />`,
    ...alternates(page).map(([hreflang, href]) => `<link rel="alternate" hreflang="${hreflang}" href="${href}" />`),
    meta("property", "og:type", page === "cv" ? "profile" : "website"),
    meta("property", "og:url", url),
    meta("property", "og:title", title),
    meta("property", "og:description", description),
    meta("property", "og:locale", language),
    meta("property", "og:locale:alternate", other),
    meta("property", "og:image", BASE + image.file),
    meta("property", "og:image:width", "1200"),
    meta("property", "og:image:height", "630"),
    meta("property", "og:image:alt", image.alt),
    meta("name", "twitter:card", "summary_large_image"),
    meta("name", "twitter:creator", "@suckup_de"),
    `<script type="application/ld+json">${JSON.stringify(page === "cv" ? profilePageJsonLd(locale) : checkPageJsonLd(locale))}</script>`,
  ].join("\n    ");
}

/** `sitemap.xml` with every page and the day it last changed. */
export function renderSitemap(): string {
  const entries = (["cv", "check"] as const).flatMap((page) => LOCALES.map((locale) => [
    "  <url>",
    `    <loc>${PAGES[page][locale].url}</loc>`,
    `    <lastmod>${asTime(PAGES[page][locale].updated)}</lastmod>`,
    ...alternates(page).map(([hreflang, href]) => `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${href}" />`),
    "  </url>",
  ].join("\n")));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...entries,
    "</urlset>",
    "",
  ].join("\n");
}

/** Puts generated parts into a page. A missing placeholder would publish an incomplete page, so it stops the build. */
export function fillPage(html: string, parts: Readonly<Record<string, string>>): string {
  return Object.entries(parts).reduce((page, [placeholder, content]) => {
    if (!page.includes(placeholder)) throw new Error(`The page has no ${placeholder}`);
    return page.replace(placeholder, () => content);
  }, html);
}
