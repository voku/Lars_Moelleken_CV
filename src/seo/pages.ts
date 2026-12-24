import { CV_2026, localizePeriod, type CvLocale } from "../cv2026";

/** One public URL per language. `index.html`, `en/index.html` and `public/sitemap.xml` are tested against this. */
export const PAGES = {
  de: {
    url: "https://voku.github.io/Lars_Moelleken_CV/",
    title: "Lars Moelleken | PHP- & Software-Architekt, Agent-Engineering",
    description:
      "Senior PHP Developer und Software-Architekt mit rund 20 Jahren Erfahrung: typsichere PHP-8-Architekturen, Legacy-Modernisierung, PHPStan max, Agent-Engineering.",
  },
  en: {
    url: "https://voku.github.io/Lars_Moelleken_CV/en/",
    title: "Lars Moelleken | PHP & Software Architect, Agent Engineering",
    description:
      "Senior PHP developer and software architect with around 20 years of experience: type-safe PHP 8 architectures, legacy modernization, PHPStan max, agent engineering.",
  },
} as const satisfies Record<CvLocale, { url: string; title: string; description: string }>;

const PERSON_ID = `${PAGES.de.url}#person`;

/** The only structured data search engines should read. Every value comes from the CV itself. */
export function profilePageJsonLd(locale: CvLocale) {
  const { person, technologyGroups, languages, experience } = CV_2026;
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    "@id": `${PAGES[locale].url}#profile`,
    url: PAGES[locale].url,
    name: PAGES[locale].title,
    inLanguage: locale,
    dateModified: CV_2026.updated,
    mainEntity: {
      "@type": "Person",
      "@id": PERSON_ID,
      name: person.name,
      alternateName: "voku",
      jobTitle: person.headline,
      description: PAGES[locale].description,
      url: PAGES.de.url,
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

const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const list = (items: readonly string[]) => `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`;

const link = (href: string) => `<a href="${escapeHtml(href)}">${escapeHtml(href.replace(/^https:\/\//, ""))}</a>`;

/** The English CV as plain HTML, for readers without JavaScript and for the time until the app has loaded. */
export function renderEnglishCv(): string {
  const { person, experience, projects, education, technologyGroups, languages } = CV_2026;
  return [
    `<h1>${escapeHtml(`${person.name} — ${person.headline}`)}</h1>`,
    `<p><a href="${new URL(PAGES.de.url).pathname}" hreflang="de" lang="de">Deutsche Version</a></p>`,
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

/** Fills the placeholders in `en/index.html`. A missing one would publish an empty page, so it stops the build. */
export function fillEnglishPage(html: string): string {
  const parts = {
    "<!--profile-json-ld-->": `<script type="application/ld+json">${JSON.stringify(profilePageJsonLd("en"))}</script>`,
    "<!--static-cv-->": renderEnglishCv(),
  };
  return Object.entries(parts).reduce((page, [placeholder, content]) => {
    if (!page.includes(placeholder)) throw new Error(`en/index.html has no ${placeholder}`);
    return page.replace(placeholder, () => content);
  }, html);
}
