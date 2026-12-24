import { CV_2026, localizePeriod, type CvLocale } from "../cv2026";

export type PageKind = "cv" | "check";

const BASE = "https://voku.github.io/Lars_Moelleken_CV/";

/** One public URL per page and language. The HTML files and `public/sitemap.xml` are tested against this. */
export const PAGES = {
  cv: {
    de: {
      url: BASE,
      title: "Lars Moelleken | PHP- & Software-Architekt, Agent-Engineering",
      description:
        "Senior PHP Developer und Software-Architekt mit rund 20 Jahren Erfahrung: typsichere PHP-8-Architekturen, Legacy-Modernisierung, PHPStan max, Agent-Engineering.",
    },
    en: {
      url: `${BASE}en/`,
      title: "Lars Moelleken | PHP & Software Architect, Agent Engineering",
      description:
        "Senior PHP developer and software architect with around 20 years of experience: type-safe PHP 8 architectures, legacy modernization, PHPStan max, agent engineering.",
    },
  },
  check: {
    de: {
      url: `${BASE}check/`,
      title: "CV-Check: versteckten Text in Lebensläufen finden",
      description:
        "Zeigt weiße, winzige und verdeckte Schrift in PDF- und HTML-Lebensläufen, auch Befehle an eine KI. Kostenlos, im Browser, die Datei bleibt auf Ihrem Gerät.",
    },
    en: {
      url: `${BASE}en/check/`,
      title: "CV Check: find hidden text in CVs and résumés",
      description:
        "Shows white, tiny and covered text in PDF and HTML CVs, including orders to an AI. Free, runs in your browser, and the file stays on your device.",
    },
  },
} as const satisfies Record<PageKind, Record<CvLocale, { url: string; title: string; description: string }>>;

const PERSON_ID = `${PAGES.cv.de.url}#person`;

/** The only structured data search engines should read. Every value comes from the CV itself. */
export function profilePageJsonLd(locale: CvLocale) {
  const { person, technologyGroups, languages, experience } = CV_2026;
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    "@id": `${PAGES.cv[locale].url}#profile`,
    url: PAGES.cv[locale].url,
    name: PAGES.cv[locale].title,
    inLanguage: locale,
    dateModified: CV_2026.updated,
    mainEntity: {
      "@type": "Person",
      "@id": PERSON_ID,
      name: person.name,
      alternateName: "voku",
      jobTitle: person.headline,
      description: PAGES.cv[locale].description,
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
      knowsLanguage: languages.map(({ label }) => label.en),
      knowsAbout: [...technologyGroups.flatMap(({ technologies }) => technologies), "Value objects and enums", "Software architecture", "Legacy modernization"],
      sameAs: [
        person.linkedin,
        person.github,
        person.website,
        "https://suckup.de",
        person.x,
        "https://phpc.social/@voku",
        "https://bsky.app/profile/voku.bsky.social",
        "https://packagist.org/packages/voku/",
      ],
    },
  };
}

/** Tells search engines what the CV-Check is. */
export function checkPageJsonLd(locale: CvLocale) {
  const { url, title, description } = PAGES.check[locale];
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    "@id": `${url}#app`,
    url,
    name: locale === "de" ? "CV-Check" : "CV Check",
    headline: title,
    description,
    inLanguage: locale,
    applicationCategory: "SecurityApplication",
    operatingSystem: "Any",
    offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
    author: { "@type": "Person", "@id": PERSON_ID, name: CV_2026.person.name, url: PAGES.cv.de.url },
  };
}

const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const list = (items: readonly string[]) => `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`;

const link = (href: string) => `<a href="${escapeHtml(href)}">${escapeHtml(href.replace(/^https:\/\//, ""))}</a>`;

/** The English CV as plain HTML, for readers without JavaScript and for the time until the app has loaded. */
export function renderEnglishCv(): string {
  const { person, experience, projects, education, technologyGroups, languages } = CV_2026;
  return [
    `<h1>${escapeHtml(`${person.name} — ${person.headline}`)}</h1>`,
    `<p><a href="${new URL(PAGES.cv.de.url).pathname}" hreflang="de" lang="de">Deutsche Version</a></p>`,
    `<section><h2>Profile</h2><p>${escapeHtml(person.summary.en)}</p></section>`,
    "<section><h2>Experience</h2>",
    ...experience.map((job) =>
      `<article><h3>${escapeHtml(`${localizePeriod(job.period, "en")} · ${job.company}`)}</h3>`
      + `<p><strong>${escapeHtml(job.title.en)}</strong></p>${list(job.bullets.map(({ en }) => escapeHtml(en)))}</article>`),
    "</section>",
    "<section><h2>Open source and selected projects</h2>",
    list(projects.map((project) =>
      `<strong>${escapeHtml(project.label.en)}</strong>: ${escapeHtml(project.description.en)}`
      + ("links" in project && project.links ? ` ${project.links.map(link).join(", ")}` : ""))),
    "</section>",
    "<section><h2>Technologies</h2>",
    list(technologyGroups.map(({ label, technologies }) => escapeHtml(`${label.en}: ${technologies.join(", ")}`))),
    "</section>",
    "<section><h2>Education</h2>",
    list(education.map(({ period, qualification }) => escapeHtml(`${period} · ${qualification.en}`))),
    "</section>",
    "<section><h2>Languages</h2>",
    list(languages.map(({ label, level }) => escapeHtml(`${label.en}: ${level.en}`))),
    "</section>",
    "<section><h2>Contact</h2>",
    list([`<a href="mailto:${person.email}">${person.email}</a>`, ...[person.website, person.github, person.linkedin, person.x].map(link)]),
    "</section>",
  ].join("\n");
}

/** Puts generated parts into a page. A missing placeholder would publish an incomplete page, so it stops the build. */
export function fillPage(html: string, parts: Readonly<Record<string, string>>): string {
  return Object.entries(parts).reduce((page, [placeholder, content]) => {
    if (!page.includes(placeholder)) throw new Error(`The page has no ${placeholder}`);
    return page.replace(placeholder, () => content);
  }, html);
}

const jsonLd = (data: object) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

/** Fills `en/index.html` from the CV data. The German page is written by hand in `index.html`. */
export function fillEnglishPage(html: string): string {
  return fillPage(html, { "<!--profile-json-ld-->": jsonLd(profilePageJsonLd("en")), "<!--static-cv-->": renderEnglishCv() });
}

/** Head of a CV-Check page: everything search engines and link previews read. */
export function renderCheckHead(locale: CvLocale): string {
  const { url, title, description } = PAGES.check[locale];
  const alternate = (hreflang: string, href: string) => `<link rel="alternate" hreflang="${hreflang}" href="${href}" />`;
  const meta = (key: "name" | "property", name: string, content: string) => `<meta ${key}="${name}" content="${escapeHtml(content)}" />`;
  return [
    `<title>${escapeHtml(title)}</title>`,
    meta("name", "description", description),
    `<link rel="canonical" href="${url}" />`,
    alternate("de", PAGES.check.de.url),
    alternate("en", PAGES.check.en.url),
    alternate("x-default", PAGES.check.en.url),
    meta("property", "og:type", "website"),
    meta("property", "og:url", url),
    meta("property", "og:title", title),
    meta("property", "og:description", description),
    meta("property", "og:locale", locale === "de" ? "de_DE" : "en_US"),
    meta("name", "twitter:card", "summary"),
    meta("name", "twitter:creator", "@suckup_de"),
    jsonLd(checkPageJsonLd(locale)),
  ].join("\n    ");
}
