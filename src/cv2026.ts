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

/** A page where readers can check a claim. */
export interface CvSource {
  readonly label: LocalizedCvText;
  readonly url: string;
}

/** One piece of work, told so that a reader can tell what is done, what is proven and what is not. */
export interface CvCaseStudy {
  readonly id: string;
  readonly title: LocalizedCvText;
  readonly context: LocalizedCvText;
  readonly problem: LocalizedCvText;
  readonly decision: LocalizedCvText;
  readonly implementation: LocalizedCvText;
  /** Only finished work. Plans, open questions and missing measurements belong in `limits`. */
  readonly outcome: LocalizedCvText;
  readonly limits: LocalizedCvText;
  readonly sources: readonly CvSource[];
}

/** A repository below `CV_2026.person.github`. */
export interface CvLibrary {
  readonly name: string;
  /** Year in which the repository was created on GitHub. */
  readonly since: number;
  /** Installations of the Packagist package on `CV_2026.packagist.asOf`. */
  readonly installs: number;
  readonly description: LocalizedCvText;
  /** Where readers can check what the description says. */
  readonly source?: string;
}

export interface CvProjectGroup {
  readonly label: LocalizedCvText;
  readonly description: LocalizedCvText;
  readonly repositories: readonly string[];
}

const PACKAGIST = "https://packagist.org/packages/voku/";
const REPOSITORIES = "https://github.com/voku";

export const CV_2026 = {
  /** Day of the last real change to the CV. The page, the sitemap and the structured data show it, so only change it together with the CV. */
  updated: "2026-12-25",
  person: {
    name: "Lars Moelleken",
    alias: "voku",
    headline: "Senior Software Engineer & PHP Architect",
    location: {
      de: "46562 Voerde, NRW, Deutschland",
      en: "46562 Voerde, NRW, Germany",
    },
    email: "lars@moelleken.org",
    github: REPOSITORIES,
    profiles: [
      { label: "GitHub", url: REPOSITORIES },
      { label: "LinkedIn", url: "https://www.linkedin.com/in/larsmoelleken/" },
      { label: "moelleken.org", url: "https://moelleken.org" },
      { label: "Blog (suckup.de)", url: "https://suckup.de" },
      { label: "Packagist", url: PACKAGIST },
      { label: "X", url: "https://x.com/suckup_de" },
      { label: "Mastodon", url: "https://phpc.social/@voku" },
      { label: "Bluesky", url: "https://bsky.app/profile/voku.bsky.social" },
    ],
    tagline: {
      de: "Komplexe Softwaresysteme sicher veränderbar machen.",
      en: "Making complex software systems safe to change.",
    },
    /** First sentences of the page. They have to make sense on their own, because search results and AI answers quote them alone. */
    lead: {
      de: "Lars Moelleken (voku) aus Voerde (NRW) entwickelt als Senior Software Engineer und PHP-Architekt bei REMONDIS IT Services geschäftskritische Systeme schrittweise weiter, ohne Zuverlässigkeit, Sicherheit oder Kompatibilität aufzugeben. Maintainer von portable-ascii, das seit Laravel 7 in jeder Laravel-Installation steckt, und weiteren PHP-Bibliotheken.",
      en: "Lars Moelleken (voku) from Voerde, Germany, is a senior software engineer and PHP architect at REMONDIS IT Services, evolving business-critical systems step by step without giving up reliability, security or compatibility. Maintainer of portable-ascii, part of every Laravel installation since Laravel 7, and of other PHP libraries.",
    },
    summary: {
      de: "Seit 2007 arbeite ich beruflich in der IT: erst mit Linux-Servern, dann in der Backend-Entwicklung, heute mit Identitäts- und Berechtigungssystemen in Unternehmen, dazu seit 2013 als Maintainer von Open-Source-Bibliotheken. Ich modernisiere schrittweise statt mit einem Neubau, prüfe Änderungen automatisch und senke so Aufwand und Risiko jeder weiteren Änderung. Für die Arbeit mit Coding-Agenten gelten dieselben Regeln: an echten Aufgaben messen, feste Prüfungen einbauen und nur behalten, was nachweislich hilft.",
      en: "I have worked professionally in IT since 2007: first with Linux servers, then in backend development, today with identity and access systems for enterprises, and since 2013 also as a maintainer of open-source libraries. I modernize step by step instead of rebuilding, verify changes automatically, and so lower the cost and risk of every change that follows. The same rules apply to my work with coding agents: measure on real tasks, build in deterministic checks, and keep only what demonstrably helps.",
    },
    principles: [
      {
        title: { de: "Änderungen sicher machen", en: "Make change safe" },
        text: {
          de: "Schrittweise modernisieren, bewährtes Verhalten erhalten und jede Änderung an echten Anforderungen prüfen.",
          en: "Modernize incrementally, preserve established behavior, and verify changes against real requirements.",
        },
      },
      {
        title: { de: "Aus wiederkehrenden Fehlern Prüfungen machen", en: "Turn recurring failures into executable knowledge" },
        text: {
          de: "Was sich wiederholt, übernehmen Tests, statische Analyse und feste Regeln statt erneuter Handarbeit.",
          en: "Replace repeated manual reasoning with automated tests, static analysis, and deterministic guardrails.",
        },
      },
      {
        title: { de: "Komplexität abbauen, auch die eigene", en: "Reduce complexity, including your own" },
        text: {
          de: "Architektur und Abläufe an messbaren Ergebnissen prüfen und entfernen, was seinen Aufwand nicht wert ist.",
          en: "Evaluate architecture and processes against measurable outcomes, and remove what does not justify its cost.",
        },
      },
    ],
  },
  /** Installations of all packages below "voku" on Packagist. Packagist counts every download, also those of build servers. */
  packagist: { asOf: "2026-12-25", packages: 64, installs: 671_007_131, url: PACKAGIST },
  /** Work for the employer: responsibilities only, no details of internal systems and no figures. */
  enterpriseWork: [
    {
      id: "case-modernization",
      title: { de: "Modernisierung von Enterprise-Anwendungen", en: "Modernization of Enterprise Applications" },
      company: "REMONDIS IT Services",
      text: {
        de: "Schrittweise Modernisierung geschäftskritischer PHP-Anwendungen mit Schwerpunkt auf Wartbarkeit, Softwarearchitektur, statischer Analyse, automatisierten Tests und nachhaltigen technischen Verbesserungen, ohne bestehende Geschäftsprozesse zu beeinträchtigen.",
        en: "Incremental modernization of business-critical PHP applications, focusing on maintainability, software architecture, static analysis, automated testing, and sustainable technical improvements without disrupting existing business processes.",
      },
    },
    {
      id: "case-access",
      title: { de: "Identity & Access Management", en: "Identity & Access Management" },
      company: "REMONDIS IT Services",
      text: {
        de: "Entwurf und Entwicklung von Lösungen für das Identitäts- und Zugriffsmanagement in Unternehmen mit Schwerpunkt auf transparenten Berechtigungen, der Analyse wirksamer Zugriffsrechte, Prozessautomatisierung und der sicheren Anbindung an Verzeichnis- und Cloud-Dienste.",
        en: "Design and development of solutions for enterprise identity and access management, focusing on permission transparency, effective access analysis, process automation, and secure integration with enterprise directory and cloud services.",
      },
    },
  ],
  caseStudies: [
    {
      id: "case-libraries",
      title: { de: "PHP-Bibliotheken pflegen, auf die sich andere verlassen", en: "Maintaining PHP libraries that others build on" },
      context: { de: "portable-ascii und portable-utf8 · Open Source", en: "portable-ascii and portable-utf8 · open source" },
      problem: {
        de: "Laravel und andere Projekte setzen die Bibliotheken voraus. Schon ein anders umgewandeltes Zeichen ändert dort Adressen, Dateinamen oder Suchergebnisse.",
        en: "Laravel and other projects depend on these libraries. A single character converted differently changes their URLs, file names or search results.",
      },
      decision: {
        de: "Alte PHP-Versionen weiter unterstützen, gegen andere Implementierungen vergleichen und geänderte Ausgaben mit Beispielen im Changelog nennen.",
        en: "Keep supporting old PHP versions, compare against other implementations, and list changed output with examples in the changelog.",
      },
      implementation: {
        de: "portable-utf8 wird auf elf PHP-Versionen getestet, von 7.1 bis 8.6, auch mit den Ideen aus Perls UTF-8-Tests. portable-ascii prüft Fälle ähnlicher Bibliotheken aus JavaScript, Python und Ruby. Ein Benchmark vergleicht Änderungen am Code mit dem Stand davor.",
        en: "portable-utf8 is tested on eleven PHP versions, from 7.1 to 8.6, including the ideas of Perl's UTF-8 tests. portable-ascii checks cases of similar libraries in JavaScript, Python and Ruby. A benchmark compares code changes with the version before.",
      },
      outcome: {
        de: "portable-ascii gehört seit Version 7 zu Laravel. Version 3.0 braucht für kurze Texte auf Russisch, Ukrainisch, Bulgarisch, Griechisch und Arabisch 59 bis 66 % weniger CPU-Instruktionen als 2.1.1.",
        en: "portable-ascii has been part of Laravel since version 7. For short texts in Russian, Ukrainian, Bulgarian, Greek and Arabic, version 3.0 needs 59 to 66% fewer CPU instructions than 2.1.1.",
      },
      limits: {
        de: "Der Vergleich gilt für ein Testprogramm, nicht für ganze Anwendungen. Einige Sprachen mit neuen Regeln wurden langsamer, lange Texte auf Zentralkurdisch um etwa 47 %.",
        en: "The comparison covers a test program, not whole applications. Some languages with new rules became slower, long texts in Central Kurdish by about 47%.",
      },
      sources: [
        { label: { de: "Tests je PHP-Version", en: "Tests per PHP version" }, url: `${REPOSITORIES}/portable-utf8/blob/aad85b77ccb769a76d11af9353aa1f30ed1dc3a4/.github/workflows/ci.yml#L21-L34` },
        { label: { de: "Messwerte zu Version 3.0", en: "Measurements for version 3.0" }, url: `${REPOSITORIES}/portable-ascii/blob/965c033c7c50b99aba7077d6040ef1cb2264753a/PERFORMANCE.md` },
        { label: { de: "Laravel 7.0: composer.json", en: "Laravel 7.0: composer.json" }, url: "https://github.com/laravel/framework/blob/v7.0.0/composer.json#L45" },
      ],
    },
    {
      id: "case-agents",
      title: { de: "Werkzeuge für Coding-Agenten mit Messungen verbessern", en: "Improving tools for coding agents with measurements" },
      context: { de: "agent-loop · Open Source", en: "agent-loop · open source" },
      problem: {
        de: "Für kleine Korrekturen lasen Coding-Agenten erst lange Anleitungen und viel Kontext, den sie nicht brauchten.",
        en: "For small fixes, coding agents first read long instructions and a lot of context that they did not need.",
      },
      decision: {
        de: "Änderungen am Werkzeug an echten Projekten messen, mit Kriterien, die vor dem ersten Lauf feststehen.",
        en: "Measure changes to the tool on real projects, with criteria written down before the first run.",
      },
      implementation: {
        de: "Neue Agenten lösen dieselben Aufgaben mit der alten und der geänderten Version. Gezählt werden korrekte Lösungen, abgeschlossene Aufgaben und Tokens. Kein Lauf wird weggelassen oder wiederholt.",
        en: "Fresh agents solve the same tasks with the old and the changed version. Correct fixes, finished tasks and tokens are counted. No run is dropped or repeated.",
      },
      outcome: {
        de: "Mit beiden Versionen waren 12 von 12 Korrekturen richtig. Die geänderte brauchte je abgeschlossener Aufgabe 23 % weniger Input-Tokens, nach Preis gewichtet 10 % weniger.",
        en: "With both versions, 12 of 12 fixes were correct. The changed one needed 23% fewer input tokens per finished task, or 10% fewer when weighted by price.",
      },
      limits: {
        de: "Ein Modell, zwei eigene Projekte, kleine Stichprobe: Das belegt keine allgemein höhere Produktivität. Zwei frühere Messungen verfehlten jeweils eines ihrer Kriterien.",
        en: "One model, two projects of my own, a small sample: this does not prove higher productivity in general. Two earlier measurements each missed one of their criteria.",
      },
      sources: [
        { label: { de: "Messung mit Kriterien", en: "Measurement with criteria" }, url: `${REPOSITORIES}/agent-loop/pull/2062` },
        { label: { de: "Frühere Messung", en: "Earlier measurement" }, url: `${REPOSITORIES}/agent-loop/pull/2057` },
      ],
    },
  ] satisfies readonly CvCaseStudy[],
  experience: [
    {
      period: "08/2023 - heute",
      company: "REMONDIS IT Services GmbH",
      title: {
        de: "Senior PHP Developer / Software Architect",
        en: "Senior PHP Developer / Software Architect",
      },
      bullets: [
        {
          de: "Schrittweise Modernisierung geschäftskritischer PHP-Anwendungen, ohne bestehende Geschäftsprozesse zu beeinträchtigen.",
          en: "Incremental modernization of business-critical PHP applications without disrupting existing business processes.",
        },
        {
          de: "Entwurf und Entwicklung von Lösungen für das Identitäts- und Zugriffsmanagement in Unternehmen.",
          en: "Design and development of solutions for enterprise identity and access management.",
        },
        {
          de: "Schwerpunkte: Softwarearchitektur, Wartbarkeit, statische Analyse und automatisierte Tests.",
          en: "Focus on software architecture, maintainability, static analysis, and automated testing.",
        },
      ],
    },
    {
      period: "02/2023 - 08/2023",
      company: "IONOS SE",
      title: { de: "Senior Developer", en: "Senior Developer" },
      bullets: [
        {
          de: "Modernisierung einer über viele Jahre gewachsenen Codebase durch verbessertes Autoloading, präzise PHPDocs, PHPStan und automatisierte CI-Prüfungen.",
          en: "Modernized a codebase that had grown over many years through improved autoloading, precise PHPDocs, PHPStan, and automated CI checks.",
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
          de: "Modernisierung eines individuellen E-Commerce-Systems mit einer großen, über viele Jahre gewachsenen Codebase.",
          en: "Modernized a custom e-commerce system with a large codebase that had grown over many years.",
        },
        {
          de: "Aufbau einer Elasticsearch-basierten Suche für einen großen Artikelbestand.",
          en: "Built an Elasticsearch-based search for a large product catalog.",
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
      title: { de: "Full Stack Developer / Team Lead", en: "Full Stack Developer / Team Lead" },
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
      installs: 564_037_622,
      description: {
        de: "Wandelt Text in ASCII um, zum Beispiel für URLs und Suchindizes. Das Laravel-Framework bringt die Bibliothek seit Version 7 (März 2020) mit.",
        en: "Converts text to ASCII, for example for URLs and search indexes. The Laravel framework has included the library since version 7 (March 2020).",
      },
      source: "https://github.com/laravel/framework/blob/v7.0.0/composer.json#L45",
    },
    {
      name: "portable-utf8",
      since: 2014,
      installs: 26_716_006,
      description: {
        de: "UTF-8-Funktionen für PHP, die auch ohne mbstring, iconv oder andere Erweiterungen des Servers arbeiten.",
        en: "UTF-8 functions for PHP that also work without mbstring, iconv or other server extensions.",
      },
    },
    {
      name: "anti-xss",
      since: 2015,
      installs: 20_449_238,
      description: {
        de: "Entfernt Skripte aus HTML-Eingaben und senkt so das Risiko von Cross-Site-Scripting.",
        en: "Removes scripts from HTML input and so reduces the risk of cross-site scripting.",
      },
    },
    {
      name: "stop-words",
      since: 2017,
      installs: 14_162_518,
      description: {
        de: "Listen von Stoppwörtern in vielen Sprachen, zum Beispiel für Suchfunktionen.",
        en: "Lists of stop words in many languages, for example for search functions.",
      },
    },
    {
      name: "simple_html_dom",
      since: 2013,
      installs: 10_822_452,
      description: {
        de: "Fork des Simple HTML DOM Parsers, der HTML mit DOMDocument und CSS-Selektoren liest statt mit Zeichenketten-Funktionen.",
        en: "Fork of the Simple HTML DOM Parser that reads HTML with DOMDocument and CSS selectors instead of string functions.",
      },
    },
    {
      name: "Arrayy",
      since: 2016,
      installs: 6_236_217,
      description: {
        de: "Macht aus PHP-Arrays lesbare Objekte mit geprüften Typen.",
        en: "Turns PHP arrays into readable objects with checked types.",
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
        de: "Eigene PHPStan-Regeln, eine kompakte Ausgabe für Coding-Agenten, ein Konfigurator in React und TypeScript sowie Architektur-Regeln über Enums und Attribute.",
        en: "Custom PHPStan rules, compact output for coding agents, a configurator in React and TypeScript, and architecture rules expressed through enums and attributes.",
      },
      repositories: ["phpstan-rules", "phpstan-agent-format", "PHPStanConfigurator", "itp-context"],
    },
    {
      label: { de: "Weitere Werkzeuge", en: "Other Tools" },
      description: {
        de: "slop-scan findet typische Muster in KI-generiertem PHP-Code (als Fork von modem-dev/slop-scan begonnen, in PHP neu geschrieben). vokuprompt macht aus Aufgabenbeschreibungen versionierbare Prompt-Contracts, geschrieben in Go.",
        en: "slop-scan finds typical patterns in AI-generated PHP code (started as a fork of modem-dev/slop-scan, rewritten in PHP). vokuprompt turns task descriptions into versionable prompt contracts, written in Go.",
      },
      repositories: ["slop-scan", "vokuprompt"],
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
      technologies: ["PHP 8.x", "MariaDB/MySQL", "SQL", "REST APIs", "Composer", "Git", "Bash", "Perl"],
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
    topics: ["Code Review", "Pair Programming", "Mentoring", "Technical Coaching"],
  },
  languages: [
    { label: { de: "Deutsch", en: "German" }, level: { de: "Muttersprache", en: "Native" } },
    { label: { de: "Englisch", en: "English" }, level: { de: "gut", en: "good" } },
  ],
  /** Roles that would fit. The titles held so far are in `experience`. */
  suitableRoles: ["Staff Engineer", "Software Architect", "PHP Architect", "Senior PHP Developer"],
  personal: {
    born: { de: "27. November 1987", en: "27 November 1987" },
    drivingLicense: { de: "Klasse B", en: "Class B" },
  },
} as const;

export function localizePeriod(period: string, locale: CvLocale): string {
  return locale === "en" ? period.replace("heute", "today") : period;
}
