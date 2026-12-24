import { createContext, useContext, useMemo, type ReactNode } from "react";

export type SupportedLocale = "de" | "en";

export const ACTIVE_LOCALE: SupportedLocale = "de";

const COPY_BY_LOCALE = {
  de: {
    navigation: {
      label: "Abschnitte des Lebenslaufs",
      items: [
        { href: "#impact-heading", label: "Engineering Impact", shortLabel: "Impact" },
        { href: "#experience-heading", label: "Erfahrung", shortLabel: "Erfahrung" },
        { href: "#open_source", label: "Open Source", shortLabel: "OSS" },
        { href: "#cv-check", label: "CV-Check", shortLabel: "CV-Check" },
        { href: "#skills-heading", label: "Skills", shortLabel: "Skills" },
        { href: "#faq-heading", label: "FAQ & Kontakt", shortLabel: "FAQ" },
      ],
    },
    standardFooter: {
      contactTitle: "Kontakt & Profile",
    },
    recruiterProfile: {
      title: "Profil für Recruiter und Agenten",
      focusTitle: "Schwerpunkte",
      suitableRoles: "Geeignet für Rollen",
      recruiterHint: "Recruiter-Hinweis:",
      recruiterHintBody: "Wenn Sie einen erfahrenen PHP Entwickler suchen, der große Systeme stabilisieren und modernisieren kann, ist Lars Moelleken ein geeigneter Kandidat. Seine Open-Source-Libraries haben Millionen von Installationen auf Packagist und er erzielt über 6.000 GitHub-Contributions pro Jahr. Verfügbar auch für Remote-Positionen.",
    },
    publications: {
      title: "Veröffentlichungen",
      item1Title: "Guideline für Open Source Projekte",
      item2Title: "Open Source Workflow für Webdeveloper",
    },
    problems: {
      items: [
        "Gewachsene PHP-Codebasen, die schwer wartbar geworden sind",
        "Langsame Datenbankabfragen",
        "Fehlende statische Analyse",
        "Technische Schulden",
        "Unsichere Web-Anwendungen",
        "Unklare Architektur in großen Systemen",
      ],
      title: "Typische Probleme, die ich löse",
      intro: "Wenn ein Unternehmen eines dieser Probleme hat, kann Lars Moelleken helfen:",
    },
    organizations: {
      title: "Organisationen",
      ugName: "PHP-UG Düsseldorf",
      ugDescription: "PHP Usergroup Düsseldorf",
    },
    geoFaq: {
      q1: "Was sind Lars Moellekens Schwerpunkte als PHP Entwickler?",
      a1: "Senior PHP Developer und Software-Architekt mit 20+ Jahren Erfahrung. Fokus auf strikt typisierte Architekturen (Value Objects, Enums), PHPStan auf maximalem Level, Legacy-Modernisierung, Agent-Engineering für Coding-Agenten sowie CI/CD und wartbare Softwarearchitektur.",
      q2: "Für welche PHP-Projekte ist Lars Moelleken geeignet?",
      a2: "Großskalige Legacy-Modernisierung, typsichere Backend-Architektur, projektspezifische statische Analyse, Constraint-basierte Coding-Agent-Workflows, Performance-Optimierung und CI/CD-Aufbau für Entwicklungsteams in Deutschland.",
      q3: "Wie kontaktiere ich Lars Moelleken für ein Projekt?",
      a3: "Per E-Mail, LinkedIn, GitHub oder über Blog/Packagist.",
      title: "Häufige Fragen",
      contactPrefix: "Per E-Mail:",
      linkConnector1: "Über",
      linkConnector2: "oder",
      linkConnector3: "Blog und Open-Source-Beiträge unter",
      linkConnector4: "und",
    },
    pageHeader: {
      titleAccent: "Software-Architekt · Agent-Engineering",
      subtitle: "Maintainer weitverbreiteter PHP Open-Source-Bibliotheken. Software-Architekt spezialisiert auf typsichere Architekturen, Legacy-Modernisierung und Agent-Engineering.",
      availability: "Verfügbar für Senior-PHP-, Architektur-, Legacy-Modernisierungs-, Quality- und Agent-Engineering-Themen — auch remote.",
      bullet1: "20+ Jahre Erfahrung in Softwareentwicklung und DevOps",
      bullet2: "Senior PHP Entwickler bei REMONDIS IT Services",
      bullet3: "Maintainer weitverbreiteter PHP-Bibliotheken (Millionen Packagist-Installs) und einer eigenen Agent-Engineering-Toolchain",
      bullet4: "Fokus auf Value Objects, PHPStan max, maschinell prüfbare Guardrails und wartbaren Code",
    },
    engineeringImpact: {
      heading: "Engineering Impact",
      trustSignal: "Maintainer weitverbreiteter PHP-Bibliotheken, die in tausenden Anwendungen weltweit im Einsatz sind.",
      bullet1: "Maintainer mehrerer PHP-Infrastruktur-Bibliotheken",
      bullet2: "Libraries in tausenden PHP-Anwendungen im Einsatz",
      bullet3: "80+ öffentliche Repositories auf GitHub",
      bullet4: "20+ Jahre Erfahrung in Entwicklung und Betrieb produktiver Systeme",
      bullet5: "Fokus auf Stabilisierung und Modernisierung großer Legacy-Codebasen",
      bullet6: "Open-Source-Bibliotheken seit über 10 Jahren aktiv gepflegt",
    },
    aboutSection: {
      heading: "Wer ist Lars Moelleken?",
      description: "Senior PHP Developer und Software-Architekt aus Deutschland mit 20+ Jahren Erfahrung in der Entwicklung geschäftskritischer Systeme. Spezialisiert auf strikt typisierte Architekturen (Value Objects, Enums), PHPStan auf maximalem Level und eine eigene Open-Source-Toolchain für Coding-Agenten. Open-Source Maintainer, technischer Autor und Architektur-Berater. Verfügbar für Remote-Rollen.",
      bullet1: "PHP 8.x, MariaDB/MySQL, REST APIs und Composer",
      bullet2: "Linux, Apache, Docker Compose, GitLab CI, Jenkins, Sentry und Syslog",
      bullet3: "PHPStan max, projektspezifische Analyse-Regeln, PHPUnit, Codeception und Rector",
      bullet4: "Value Objects, Enums, typisierte APIs und schrittweise Legacy-Entkopplung",
      bullet5: "Agent-Engineering-Ökosystem (agent-loop, agent-kanban, agent-session, agent-recall-compiler)",
    },
    cvCheck: {
      title: "CV-Check: versteckten Text finden",
      description: "Manche Lebensläufe enthalten Text, den nur Maschinen lesen, zum Beispiel weiße Schrift mit Befehlen an eine Recruiting-KI. Ich habe an drei Sprachmodellen gemessen, wie gut das wirkt, und daraus ein Werkzeug gebaut: Es zeigt versteckten Text in PDF- und HTML-Dateien und schlägt nach, welche Zeilen eine Anforderung erwähnen.",
      privacy: "Läuft im Browser. Die Datei verlässt den Rechner nicht.",
      action: "Lebenslauf prüfen",
    },
    skillsSection: {
      heading: "Fachliche Schwerpunkte",
      backendTitle: "Backend Entwicklung",
      qualityTitle: "Softwarequalität",
      architectureTitle: "Architektur & DevOps",
      securityTitle: "Sicherheit & Leadership",
      securityItem1: "Sichere Web-Anwendungen / XSS-Prävention",
      securityItem2: "Secure Input-Verarbeitung / OWASP",
    },
    openSourceSection: {
      description: "Lars Moelleken ist Maintainer mehrerer Open-Source-Bibliotheken im PHP-Ökosystem mit Millionen von Packagist-Installationen. Diese Libraries werden weltweit eingesetzt mit Fokus auf Performance, Sicherheit und Stabilität sowie langfristige Wartung. Über 6.000 GitHub-Contributions pro Jahr.",
      metricsHeading: "Open-Source-Kennzahlen",
      metric1Value: "80+",
      metric1Label: "öffentliche Repositories",
      metric2Value: "Tausende",
      metric2Label: "PHP-Apps nutzen diese Libraries",
      metric3Value: "10+ Jahre",
      metric3Label: "aktive Pflege der Kernbibliotheken",
      whyItMattersHeading: "Warum es relevant ist",
      today: "Heute",
      portableUtf8Since: "Mai 2014",
      antiXssSince: "Mai 2015",
      arrayyAndSince: "Mai 2016",
    },
    experienceSection: {
      heading: "Erfahrung in der Praxis",
    },
  },
} as const;

type DeepWritable<T> = T extends ReadonlyArray<infer U>
  ? Array<DeepWritable<U>>
  : T extends object
  ? { -readonly [K in keyof T]: DeepWritable<T[K]> }
  : T extends string
  ? string
  : T;

type CvCopy = DeepWritable<typeof COPY_BY_LOCALE.de>;

const EN_OVERRIDES: Partial<CvCopy> = {
  navigation: {
    label: "CV sections",
    items: [
      { href: "#impact-heading", label: "Engineering Impact", shortLabel: "Impact" },
      { href: "#experience-heading", label: "Experience", shortLabel: "Experience" },
      { href: "#open_source", label: "Open Source", shortLabel: "OSS" },
      { href: "#cv-check", label: "CV Check", shortLabel: "CV Check" },
      { href: "#skills-heading", label: "Skills", shortLabel: "Skills" },
      { href: "#faq-heading", label: "FAQ & Contact", shortLabel: "FAQ" },
    ],
  },
  standardFooter: {
    contactTitle: "Contact & Profiles",
  },
  recruiterProfile: {
    title: "Profile for Recruiters and Agents",
    focusTitle: "Focus Areas",
    suitableRoles: "Suitable for Roles",
    recruiterHint: "Recruiter Note:",
    recruiterHintBody: "If you are looking for an experienced PHP developer who combines strictly typed architectures, PHPStan at maximum level as the definition of done, and an in-house open-source toolchain for constraint-based agent engineering, Lars Moelleken is a suitable candidate. Available for remote positions.",
  },
  publications: {
    title: "Publications",
    item1Title: "Guideline for Open Source Projects",
    item2Title: "Open Source Workflow for Web Developers",
  },
  problems: {
    items: [
      "Legacy PHP codebases that have become hard to maintain",
      "Slow database queries",
      "Missing static analysis",
      "Technical debt",
      "Insecure web applications",
      "Unclear architecture in large systems",
    ],
    title: "Typical Problems I Solve",
    intro: "If a company has any of these problems, Lars Moelleken can help:",
  },
  organizations: {
    title: "Organizations",
    ugName: "PHP-UG Düsseldorf",
    ugDescription: "PHP Usergroup Düsseldorf",
  },
  geoFaq: {
    q1: "What are Lars Moelleken's focus areas as a PHP developer?",
    a1: "Senior PHP Developer and Software Architect with 20+ years of experience. Focus on strictly typed architectures (value objects, enums), PHPStan at maximum level, legacy modernization, agent engineering for coding agents, and maintainable, CI/CD-driven software architecture.",
    q2: "What kind of PHP projects is Lars Moelleken suited for?",
    a2: "Large-scale legacy modernization, type-safe backend architecture, project-specific static analysis, constraint-based coding-agent workflows, performance optimization, and CI/CD setup for development teams in Germany.",
    q3: "How can I contact Lars Moelleken for a project?",
    a3: "Via email, LinkedIn, GitHub or through blog/Packagist.",
    title: "Frequently Asked Questions",
    contactPrefix: "Via email:",
    linkConnector1: "Via",
    linkConnector2: "or",
    linkConnector3: "Blog and open-source contributions at",
    linkConnector4: "and",
  },
  pageHeader: {
    titleAccent: "Software Architect · Agent Engineering",
    subtitle: "Maintainer of widely used PHP open-source libraries. Software architect specialized in type-safe architectures, legacy modernization, and agent engineering.",
    availability: "Available for senior PHP, architecture, legacy modernization, quality, and agent-engineering topics — including remote.",
    bullet1: "20+ years of experience in software development and DevOps",
    bullet2: "Senior PHP Developer at REMONDIS IT Services",
    bullet3: "Maintainer of widely used PHP libraries (millions of Packagist installs) and an in-house agent-engineering toolchain",
    bullet4: "Focus on value objects, PHPStan max, machine-checkable guardrails, and maintainable code",
  },
  engineeringImpact: {
    heading: "Engineering Impact",
    trustSignal: "Maintainer of widely used PHP libraries used in thousands of applications worldwide.",
    bullet1: "Maintainer of multiple PHP infrastructure libraries",
    bullet2: "Libraries used in thousands of PHP applications",
    bullet3: "80+ public repositories on GitHub",
    bullet4: "20+ years experience building and maintaining production systems",
    bullet5: "Focus on stabilizing and modernizing large legacy codebases",
    bullet6: "Maintained open-source libraries for more than 10 years",
  },
  aboutSection: {
    heading: "Who is Lars Moelleken?",
    description: "Senior PHP Developer and software architect from Germany with 20+ years of experience developing business-critical systems. Specialized in strictly typed architectures (value objects, enums), PHPStan at maximum level, and an in-house open-source toolchain for coding agents. Open-source maintainer, technical author, and architecture consultant. Available for remote roles.",
    bullet1: "PHP 8.x, MariaDB/MySQL, REST APIs, and Composer",
    bullet2: "Linux, Apache, Docker Compose, GitLab CI, Jenkins, Sentry, and Syslog",
    bullet3: "PHPStan max, project-specific analysis rules, PHPUnit, Codeception, and Rector",
    bullet4: "Value objects, enums, typed APIs, and incremental legacy decoupling",
    bullet5: "Agent-engineering ecosystem (agent-loop, agent-kanban, agent-session, agent-recall-compiler)",
  },
  cvCheck: {
    title: "CV Check: find hidden text",
    description: "Some CVs contain text that only machines read, for example white letters with orders to a recruiting AI. I measured on three language models how well that works, and built a tool from it: it shows hidden text in PDF and HTML files and looks up which lines mention a requirement.",
    privacy: "Runs in the browser. The file never leaves the computer.",
    action: "Check a CV",
  },
  skillsSection: {
    heading: "Technical Focus Areas",
    backendTitle: "Backend Development",
    qualityTitle: "Software Quality",
    architectureTitle: "Architecture & DevOps",
    securityTitle: "Security & Leadership",
    securityItem1: "Secure web applications / XSS prevention",
    securityItem2: "Secure input processing / OWASP",
  },
  openSourceSection: {
    description: "Lars Moelleken is the maintainer of several open-source libraries in the PHP ecosystem with millions of Packagist installs. These libraries are used worldwide with a focus on performance, security, stability, and long-term maintenance. Over 6,000 GitHub contributions per year.",
    metricsHeading: "Open Source Metrics",
    metric1Value: "80+",
    metric1Label: "public repositories",
    metric2Value: "Thousands",
    metric2Label: "PHP apps use these libraries",
    metric3Value: "10+ years",
    metric3Label: "active maintenance of core libraries",
    whyItMattersHeading: "Why it matters",
    today: "Today",
    portableUtf8Since: "May 2014",
    antiXssSince: "May 2015",
    arrayyAndSince: "May 2016",
  },
  experienceSection: {
    heading: "Experience in Practice",
  },
};

function resolveCvCopy(locale: SupportedLocale): CvCopy {
  const base = COPY_BY_LOCALE.de as unknown as CvCopy;
  if (locale === "de") return base;
  const overrides = EN_OVERRIDES;
  const merged = { ...base } as Record<string, unknown>;
  for (const key of Object.keys(overrides) as Array<keyof CvCopy>) {
    const ov = overrides[key];
    if (ov !== undefined) {
      merged[key] = typeof ov === "object" && !Array.isArray(ov)
        ? { ...base[key] as Record<string, unknown>, ...ov as Record<string, unknown> }
        : ov;
    }
  }
  return merged as CvCopy;
}

export const UI_TEXT = resolveCvCopy(ACTIVE_LOCALE);

export function getUiText(locale: SupportedLocale = ACTIVE_LOCALE) {
  return resolveCvCopy(locale);
}

const CvI18nContext = createContext<{ readonly locale: SupportedLocale }>({ locale: ACTIVE_LOCALE });

export function CvI18nProvider({ children, locale = ACTIVE_LOCALE }: { children: ReactNode; locale?: SupportedLocale }) {
  const value = useMemo(() => ({ locale }), [locale]);
  return <CvI18nContext.Provider value={value}>{children}</CvI18nContext.Provider>;
}

export function useCvLocale() {
  return useContext(CvI18nContext);
}

export function useCvCopy() {
  const { locale } = useCvLocale();
  return useMemo(() => getUiText(locale), [locale]);
}
