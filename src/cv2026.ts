export type CvLocale = "de" | "en";

export interface LocalizedCvText {
  readonly de: string;
  readonly en: string;
}

export interface CvExperienceEntry {
  readonly period: string;
  readonly company: string;
  readonly title: LocalizedCvText;
  readonly context?: LocalizedCvText;
  readonly bullets: readonly LocalizedCvText[];
}

export interface CvEducationEntry {
  readonly period: string;
  readonly qualification: LocalizedCvText;
}

export interface CvTechnologyGroup {
  readonly label: LocalizedCvText;
  readonly technologies: readonly string[];
}

/** A repository below `CV_2026.person.github`. */
export interface CvLibrary {
  readonly name: string;
  /** Year in which the repository was created on GitHub. */
  readonly since: number;
  readonly description: LocalizedCvText;
  /** Where readers can check what the description says. */
  readonly source?: string;
}

export interface CvProjectGroup {
  readonly label: LocalizedCvText;
  readonly description: LocalizedCvText;
  readonly repositories: readonly string[];
}

export const CV_2026 = {
  /** Day of the last real change to the CV. The page, the sitemap and the structured data show it, so only change it together with the CV. */
  updated: "2026-12-24",
  person: {
    name: "Lars Moelleken",
    alias: "voku",
    headline: "Senior PHP Developer & Software Architect",
    location: {
      de: "46562 Voerde, NRW, Deutschland",
      en: "46562 Voerde, NRW, Germany",
    },
    email: "lars@moelleken.org",
    github: "https://github.com/voku",
    profiles: [
      { label: "GitHub", url: "https://github.com/voku" },
      { label: "LinkedIn", url: "https://www.linkedin.com/in/larsmoelleken/" },
      { label: "moelleken.org", url: "https://moelleken.org" },
      { label: "Blog (suckup.de)", url: "https://suckup.de" },
      { label: "Packagist", url: "https://packagist.org/packages/voku/" },
      { label: "X", url: "https://x.com/suckup_de" },
      { label: "Mastodon", url: "https://phpc.social/@voku" },
      { label: "Bluesky", url: "https://bsky.app/profile/voku.bsky.social" },
    ],
    tagline: {
      de: "Typsichere Architekturen, automatisierte Qualitätssicherung & Agent-Engineering",
      en: "Type-safe architectures, automated quality gates & agent engineering",
    },
    /** First sentences of the page. They have to make sense on their own, because search results and AI answers quote them alone. */
    lead: {
      de: "Lars Moelleken (voku) aus Voerde in Nordrhein-Westfalen ist Senior PHP Developer und Software-Architekt bei REMONDIS IT Services, mit rund 20 Jahren Erfahrung in der Entwicklung und Modernisierung geschäftskritischer Anwendungen. Maintainer von PHP-Bibliotheken wie portable-utf8, anti-xss, Arrayy und portable-ascii, das seit Version 7 in jeder Laravel-Installation steckt.",
      en: "Lars Moelleken (voku) is a senior PHP developer and software architect at REMONDIS IT Services, based in Voerde, Germany, with around 20 years of experience building and modernizing business-critical applications. Maintainer of PHP libraries such as portable-utf8, anti-xss, Arrayy and portable-ascii, which has been part of every Laravel installation since version 7.",
    },
    summary: {
      de: "Senior PHP Developer und Software-Architekt mit rund 20 Jahren Erfahrung in der Entwicklung, Modernisierung und dem stabilen Betrieb geschäftskritischer Anwendungen. In den letzten Jahren mit Schwerpunkt auf strikt typisierten, maschinenlesbaren Architekturen: Value Objects statt loser Arrays, PHPStan auf Maximal-Level als Definition of Done, automatisierte Constraint- statt Prompt-getriebene Workflows. Entwickelt und pflegt eine eigene Open-Source-Toolchain für Coding-Agenten (agent-loop, agent-kanban, agent-session, agent-recall-compiler), mit dem Ziel, Codebasen so umzubauen, dass sie für Menschen wartbar und für autonome Agenten sicher veränderbar sind. Kombiniert das mit klassischer Backend-, Datenbank- und Linux-Erfahrung sowie sicheren Integrationen in Unternehmenssysteme.",
      en: "Senior PHP developer and software architect with around 20 years of experience building, modernizing, and reliably operating business-critical applications. In recent years, focused on strictly typed, machine-readable architectures: value objects instead of loose arrays, PHPStan at maximum level as the definition of done, automated constraint-driven workflows instead of prompt-driven ones. Builds and maintains an open-source toolchain for coding agents (agent-loop, agent-kanban, agent-session, agent-recall-compiler), aimed at restructuring codebases so they stay maintainable for humans and safely modifiable by autonomous agents. Combines this with classic backend, database, and Linux experience plus secure integrations into enterprise systems.",
    },
  },
  experience: [
    {
      period: "08/2023 - heute",
      company: "REMONDIS IT Services GmbH",
      title: {
        de: "Senior PHP Developer / Software Architect",
        en: "Senior PHP Developer / Software Architect",
      },
      context: { de: "IT-Portal", en: "IT Portal" },
      bullets: [
        {
          de: "Technische Weiterentwicklung und Architektur eines zentralen IAM- und Berechtigungsportals für Benutzerrechte, Active Directory, Microsoft 365, Standorte, Inventar und weitere Infrastrukturprozesse.",
          en: "Technical development and architecture of a central IAM and authorization portal covering user permissions, Active Directory, Microsoft 365, locations, inventory, and additional infrastructure processes.",
        },
        {
          de: "Modernisierung einer gewachsenen PHP-8.x-Codebase mit typisierten APIs, klaren Verantwortlichkeiten, unveränderlichen Datenobjekten und schrittweiser Entkopplung von Legacy-Strukturen.",
          en: "Modernization of a mature PHP 8.x codebase using typed APIs, explicit responsibilities, immutable data objects, and incremental decoupling from legacy structures.",
        },
        {
          de: "Aufbau und Verschärfung der Qualitätskontrollen mit PHPStan auf maximalem Level, Codeception, projektspezifischen Regeln, CI/CD-Pipelines sowie nachvollziehbaren Release- und Rollback-Prozessen.",
          en: "Built and tightened quality controls with PHPStan at maximum level, Codeception, project-specific rules, CI/CD pipelines, and traceable release and rollback processes.",
        },
        {
          de: "Projektspezifische PHPStan-Regeln, die z. B. sichere Strict-Vergleiche auf ActiveRow-Properties erzwingen und für E-Mail-Spalten verbindliche Value-Object-Typen vorschreiben – maschinell prüfbare Guardrails statt Dokumentation, die auch von Coding-Agenten nicht unterlaufen werden können.",
          en: "Wrote project-specific PHPStan rules that, for example, enforce safe strict comparisons on ActiveRow properties and require value-object types for email columns – machine-checkable guardrails rather than documentation, ones a coding agent cannot silently bypass.",
        },
        {
          de: "Integration und Automatisierung von LDAP/Active Directory, Microsoft 365/Exchange, ScriptRunner/PowerShell sowie AS/400-Systemen.",
          en: "Integration and automation of LDAP/Active Directory, Microsoft 365/Exchange, ScriptRunner/PowerShell, and AS/400 systems.",
        },
        {
          de: "Verbesserung von Sicherheit und Zuverlässigkeit durch CSRF-Schutz, Prepared Statements, XSS-/SQLi-Erkennung, Upload-Prüfungen, zentrales Fehlerhandling und belastbare Smoke-Tests.",
          en: "Improved security and reliability through CSRF protection, prepared statements, XSS/SQLi detection, upload validation, centralized error handling, and robust smoke tests.",
        },
        {
          de: "Performance-Optimierung durch Slow-Query-Analyse, EXPLAIN-Auswertungen, gezielte Composite-Indizes und schnellere Export- und Hintergrundprozesse.",
          en: "Performance optimization through slow-query analysis, EXPLAIN evaluation, targeted composite indexes, and faster export and background processes.",
        },
      ],
    },
    {
      period: "02/2023 - 08/2023",
      company: "IONOS SE",
      title: { de: "PHP Developer", en: "PHP Developer" },
      bullets: [
        {
          de: "Modernisierung einer rund 20 Jahre alten Codebase durch verbessertes Autoloading, präzise PHPDocs, PHPStan und automatisierte CI-Prüfungen.",
          en: "Modernized an approximately 20-year-old codebase through improved autoloading, precise PHPDocs, PHPStan, and automated CI checks.",
        },
        {
          de: "Stabilisierung und zuverlässigere Gestaltung der Datenbankanbindung.",
          en: "Stabilized and improved the reliability of the database integration.",
        },
        {
          de: "Kleine, überprüfbare Änderungen mit Fokus auf Wartbarkeit und risikoarme Migration.",
          en: "Delivered small, verifiable changes focused on maintainability and low-risk migration.",
        },
      ],
    },
    {
      period: "06/2017 - 02/2023",
      company: "MEERX.de | VDMG connect GmbH",
      title: { de: "PHP Developer", en: "PHP Developer" },
      context: { de: "E-Commerce und CRM", en: "E-commerce and CRM" },
      bullets: [
        {
          de: "Modernisierung eines individuellen E-Commerce-Systems und einer rund 15 Jahre gewachsenen Codebase mit etwa 10.000 PHP-Klassen.",
          en: "Modernized a custom e-commerce system and an approximately 15-year-old codebase containing around 10,000 PHP classes.",
        },
        {
          de: "Aufbau einer Elasticsearch-basierten Suche für mehrere Millionen Artikeldatensätze.",
          en: "Built an Elasticsearch-based search for several million product records.",
        },
        {
          de: "Realisierung der Amazon-Anbindung an das interne CRM.",
          en: "Implemented the Amazon integration for the internal CRM.",
        },
        {
          de: "Einführung und Ausbau von PHPStan, automatisierten Tests, präzisen PHPDocs und CI-Checks.",
          en: "Introduced and expanded PHPStan, automated tests, precise PHPDocs, and CI checks.",
        },
      ],
    },
    {
      period: "08/2011 - 05/2017",
      company: "menadwork kommunikation GmbH",
      title: { de: "Full Stack Developer", en: "Full Stack Developer" },
      bullets: [
        {
          de: "Entwicklung eines internen CMS für die Anforderungen der Agentur.",
          en: "Developed an internal CMS for the agency's requirements.",
        },
        {
          de: "Umsetzung von Websites und E-Mail-Templates mit PHP, HTML, CSS und JavaScript.",
          en: "Implemented websites and email templates using PHP, HTML, CSS, and JavaScript.",
        },
        {
          de: "Einführung von Git sowie automatisierten Tests mit Jenkins.",
          en: "Introduced Git and automated tests with Jenkins.",
        },
      ],
    },
    {
      period: "08/2007 - 08/2010",
      company: "Global Village GmbH",
      title: { de: "Linux Systemadministrator", en: "Linux Systems Administrator" },
      bullets: [
        {
          de: "Automatisierung und Entwicklung mit Bash, PHP und Perl.",
          en: "Automation and development with Bash, PHP, and Perl.",
        },
        {
          de: "Installation, Aktualisierung, Monitoring und Fehleranalyse von Linux-Servern.",
          en: "Installed, updated, monitored, and troubleshot Linux servers.",
        },
        {
          de: "Technischer Kundensupport für Server, Websites, E-Mail und DSL.",
          en: "Provided technical customer support for servers, websites, email, and DSL.",
        },
        {
          de: "Betrieb des Serverraums einschließlich Hardwaretausch, Verkabelung und Monitoring.",
          en: "Operated the server room, including hardware replacement, cabling, and monitoring.",
        },
      ],
    },
  ] satisfies readonly CvExperienceEntry[],
  libraries: [
    {
      name: "portable-ascii",
      since: 2019,
      description: {
        de: "Wandelt Text in ASCII um, zum Beispiel für URLs und Suchindizes. Das Laravel-Framework bringt die Bibliothek seit Version 7 (März 2020) mit.",
        en: "Converts text to ASCII, for example for URLs and search indexes. The Laravel framework has included the library since version 7 (March 2020).",
      },
      source: "https://github.com/laravel/framework/blob/13.x/composer.json",
    },
    {
      name: "portable-utf8",
      since: 2014,
      description: {
        de: "UTF-8-Funktionen für PHP, die auch ohne mbstring, iconv oder andere Erweiterungen des Servers arbeiten.",
        en: "UTF-8 functions for PHP that also work without mbstring, iconv or other server extensions.",
      },
    },
    {
      name: "anti-xss",
      since: 2015,
      description: {
        de: "Entfernt Cross-Site-Scripting aus Eingaben, bevor eine PHP-Anwendung sie ausgibt.",
        en: "Removes cross-site scripting from input before a PHP application prints it.",
      },
    },
    {
      name: "Arrayy",
      since: 2016,
      description: {
        de: "Macht aus PHP-Arrays lesbare Objekte mit geprüften Typen.",
        en: "Turns PHP arrays into readable objects with checked types.",
      },
    },
    {
      name: "simple_html_dom",
      since: 2013,
      description: {
        de: "Fork des Simple HTML DOM Parsers, der HTML mit DOMDocument und CSS-Selektoren liest statt mit Zeichenketten-Funktionen.",
        en: "Fork of the Simple HTML DOM Parser that reads HTML with DOMDocument and CSS selectors instead of string functions.",
      },
    },
    {
      name: "stop-words",
      since: 2017,
      description: {
        de: "Listen von Stoppwörtern in vielen Sprachen, zum Beispiel für Suchfunktionen.",
        en: "Lists of stop words in many languages, for example for search functions.",
      },
    },
    {
      name: "email-check",
      since: 2015,
      description: {
        de: "Prüft E-Mail-Adressen auf Schreibweise, Domain, Tippfehler und Wegwerf-Anbieter.",
        en: "Checks email addresses for syntax, domain, typos and throwaway providers.",
      },
    },
    {
      name: "phpstan-rules",
      since: 2022,
      description: {
        de: "Zusätzliche Regeln für PHPStan, zum Beispiel gegen Vergleiche, die seit PHP 8 anders ausgehen.",
        en: "Additional rules for PHPStan, for example against comparisons that turn out differently since PHP 8.",
      },
    },
  ] satisfies readonly CvLibrary[],
  projects: [
    {
      label: { de: "Agent-Engineering-Ökosystem", en: "Agent Engineering Ecosystem" },
      description: {
        de: "Git-native CLI-Werkzeuge für Task-Scope, Sitzungszustand, selektiven Kontext-Recall, Verifikation und kontrolliertes, menschlich freigegebenes Lernen von Coding-Agenten.",
        en: "Git-native CLI tools for task scope, session state, selective context recall, verification, and controlled, human-approved learning for coding agents.",
      },
      repositories: ["agent-loop", "agent-kanban", "agent-session", "agent-recall-compiler", "agent-learning"],
    },
    {
      label: { de: "PHPStan-Toolchain", en: "PHPStan Toolchain" },
      description: {
        de: "Kompakte, agentenlesbare PHPStan-Ausgabe, ein React/TypeScript-Tool zur Konfiguration von PHPStan-Presets und Architektur-Regeln über typisierte Enums und Attribute.",
        en: "Compact, agent-readable PHPStan output, a React/TypeScript tool for configuring PHPStan presets, and architecture rules expressed through typed enums and attributes.",
      },
      repositories: ["phpstan-agent-format", "PHPStanConfigurator", "itp-context"],
    },
    {
      label: { de: "slop-scan", en: "slop-scan" },
      description: {
        de: "Deterministische, heuristische PHP-Analyse-CLI zur Erkennung typischer KI-generierter Code-Muster. Als Fork von modem-dev/slop-scan begonnen und in PHP neu geschrieben.",
        en: "Deterministic, heuristic PHP analysis CLI for detecting typical patterns in AI-generated code. Started as a fork of modem-dev/slop-scan and rewritten in PHP.",
      },
      repositories: ["slop-scan"],
    },
    {
      label: { de: "vokuprompt", en: "vokuprompt" },
      description: {
        de: "Go-Tool, das Aufgabenbeschreibungen in deterministische, versionierbare Prompt-Contracts überführt.",
        en: "Go tool that converts task descriptions into deterministic, versionable prompt contracts.",
      },
      repositories: ["vokuprompt"],
    },
  ] satisfies readonly CvProjectGroup[],
  education: [
    {
      period: "2011 - 2013",
      qualification: {
        de: "Fachinformatiker Anwendungsentwicklung",
        en: "IT Specialist for Application Development",
      },
    },
    {
      period: "2010 - 2011",
      qualification: {
        de: "Hochschule Niederrhein - Informatik, ohne Abschluss",
        en: "Hochschule Niederrhein - Computer Science, without degree",
      },
    },
    {
      period: "2007 - 2010",
      qualification: {
        de: "Fachinformatiker Systemintegration",
        en: "IT Specialist for System Integration",
      },
    },
    {
      period: "2004 - 2007",
      qualification: {
        de: "Staatlich geprüfter Assistent für Betriebsinformatik",
        en: "State-certified Assistant for Business Information Technology",
      },
    },
  ] satisfies readonly CvEducationEntry[],
  technologyGroups: [
    {
      label: { de: "Backend", en: "Backend" },
      technologies: ["PHP 8.x", "MariaDB/MySQL", "SQL", "REST APIs", "Composer", "Bash", "Perl"],
    },
    {
      label: { de: "Qualität", en: "Quality" },
      technologies: ["PHPStan (max)", "PHPUnit", "Codeception", "php-cs-fixer", "Rector", "PHPDocs", "CI/CD"],
    },
    {
      label: { de: "Agent-Engineering", en: "Agent Engineering" },
      technologies: ["agent-loop", "agent-kanban", "agent-session", "agent-recall-compiler", "Prompt Contracts"],
    },
    {
      label: { de: "Plattform", en: "Platform" },
      technologies: ["Linux", "Apache", "Docker Compose", "GitLab CI", "Jenkins", "Sentry", "Syslog"],
    },
    {
      label: { de: "Frontend & Integration", en: "Frontend & Integration" },
      technologies: ["HTML5", "CSS/SASS", "JavaScript/TypeScript", "jQuery", "Bootstrap", "React", "LDAP/AD", "M365/Exchange", "PowerShell"],
    },
    {
      label: { de: "Architektur & Sicherheit", en: "Architecture & Security" },
      technologies: ["Software Architecture", "Value Objects & Enums", "Legacy Modernization", "OOP/SOLID", "XSS Prevention", "OWASP", "Performance Profiling"],
    },
  ] satisfies readonly CvTechnologyGroup[],
  collaboration: {
    label: { de: "Zusammenarbeit", en: "Collaboration" },
    topics: ["Code Review", "Pair Programming", "Team Lead", "Mentoring", "Technical Coaching"],
  },
  languages: [
    { label: { de: "Deutsch", en: "German" }, level: { de: "Muttersprache", en: "Native" } },
    { label: { de: "Englisch", en: "English" }, level: { de: "gut", en: "good" } },
  ],
  personal: {
    born: { de: "27. November 1987", en: "27 November 1987" },
    drivingLicense: { de: "Klasse B", en: "Class B" },
  },
} as const;

export function localizePeriod(period: string, locale: CvLocale): string {
  return locale === "en" ? period.replace("heute", "today") : period;
}

export function localizeCv(text: LocalizedCvText, locale: CvLocale): string {
  return text[locale];
}
