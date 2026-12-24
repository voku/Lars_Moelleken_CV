import type { CvLocale } from "../cv2026";

interface Link {
  readonly text: string;
  readonly url: string;
}

interface CvTexts {
  readonly sections: string;
  readonly headline: string;
  readonly navigation: readonly { readonly target: string; readonly label: string }[];
  readonly impactTitle: string;
  readonly impact: readonly { readonly label: string; readonly value: string; readonly detail: string }[];
  readonly aboutTitle: string;
  readonly experienceTitle: string;
  readonly educationTitle: string;
  readonly personalTitle: string;
  readonly born: string;
  readonly drivingLicense: string;
  readonly openSource: string;
  readonly openSourceNumbers: readonly { readonly value: string; readonly label: string; readonly source: Link }[];
  readonly since: string;
  readonly source: string;
  readonly projectsTitle: string;
  readonly checkTitle: string;
  readonly check: string;
  readonly checkPrivacy: string;
  readonly checkAction: string;
  readonly skillsTitle: string;
  readonly publicationsTitle: string;
  readonly publications: readonly { readonly title: string; readonly event: string; readonly year: string }[];
  readonly organizationsTitle: string;
  readonly organization: { readonly name: string; readonly description: string };
  readonly problemsTitle: string;
  readonly problemsIntro: string;
  readonly problems: readonly string[];
  readonly recruiterTitle: string;
  readonly positioningLabel: string;
  readonly positioning: string;
  readonly assignmentLabel: string;
  readonly assignments: readonly string[];
  readonly role: string;
  readonly employer: string;
  readonly location: string;
  readonly suitableRoles: string;
  readonly faqTitle: string;
  readonly faq: readonly { readonly question: string; readonly answer: string }[];
  readonly contactQuestion: string;
  readonly contact: readonly [beforeMail: string, afterMail: string];
  readonly footerTitle: string;
  readonly updated: string;
}

const PACKAGIST: Link = { text: "Packagist", url: "https://packagist.org/packages/voku/" };
const GITHUB: Link = { text: "GitHub", url: "https://github.com/voku" };

/** The words around the facts. The facts themselves are in `cv2026.ts`. */
export const CV_TEXTS: Record<CvLocale, CvTexts> = {
  de: {
    sections: "Abschnitte des Lebenslaufs",
    headline: "PHP- & Software-Architekt · Agent-Engineering",
    navigation: [
      { target: "impact-heading", label: "Engineering Impact" },
      { target: "experience-heading", label: "Erfahrung" },
      { target: "open_source", label: "Open Source" },
      { target: "cv-check", label: "CV-Check" },
      { target: "skills-heading", label: "Skills" },
      { target: "faq-heading", label: "FAQ & Kontakt" },
    ],
    impactTitle: "Engineering Impact",
    impact: [
      { label: "Erfahrung", value: "~20 Jahre", detail: "PHP-, Backend-, Datenbank- und Linux-Systeme" },
      { label: "Qualität", value: "PHPStan max", detail: "PHPUnit, Codeception, CI/CD, präzise PHPDocs" },
      { label: "Enterprise", value: "IAM + M365", detail: "LDAP/AD, Exchange, PowerShell und AS/400" },
    ],
    aboutTitle: "Wer ist Lars Moelleken?",
    experienceTitle: "Erfahrung in der Praxis",
    educationTitle: "Ausbildung",
    personalTitle: "Sprachen & persönliche Angaben",
    born: "Geboren",
    drivingLicense: "Führerschein",
    openSource: "Lars Moelleken pflegt seit über zehn Jahren Open-Source-Bibliotheken für PHP. Im Mittelpunkt stehen Unicode, Sicherheit, Typisierung, Abwärtskompatibilität und stabile APIs. Solche Bibliotheken sind sicherheitskritisch für jede automatisierte Ein- und Ausgabe von Text, auch an den Schnittstellen von Sprachmodellen.",
    openSourceNumbers: [
      { value: "Millionen", label: "Installationen der Bibliotheken", source: PACKAGIST },
      { value: "130+", label: "eigene öffentliche Repositories", source: GITHUB },
      { value: "6.000+", label: "Contributions pro Jahr", source: GITHUB },
    ],
    since: "seit",
    source: "Quelle",
    projectsTitle: "Werkzeuge für Coding-Agenten und Codequalität",
    checkTitle: "CV-Check: versteckten Text finden",
    check: "Manche Lebensläufe enthalten Text, den nur Maschinen lesen, zum Beispiel weiße Schrift mit Befehlen an eine Recruiting-KI. Ich habe an drei Sprachmodellen gemessen, wie gut das wirkt, und daraus ein Werkzeug gebaut: Es zeigt versteckten Text in PDF- und HTML-Dateien und schlägt nach, welche Zeilen eine Anforderung erwähnen.",
    checkPrivacy: "Läuft im Browser. Die Datei verlässt den Rechner nicht.",
    checkAction: "Lebenslauf prüfen",
    skillsTitle: "Fachliche Schwerpunkte",
    publicationsTitle: "Veröffentlichungen",
    publications: [
      { title: "Guideline für Open Source Projekte", event: "Webworker NRW 2015", year: "2015" },
      { title: "Open Source Workflow für Webdeveloper", event: "OpenRheinRuhr 2014", year: "2014" },
    ],
    organizationsTitle: "Organisationen",
    organization: { name: "PHP-UG Düsseldorf", description: "PHP Usergroup Düsseldorf" },
    problemsTitle: "Typische Probleme, die ich löse",
    problemsIntro: "Wenn ein Unternehmen eines dieser Probleme hat, kann Lars Moelleken helfen:",
    problems: [
      "Gewachsene PHP-Codebasen, die schwer wartbar geworden sind",
      "Langsame Datenbankabfragen",
      "Fehlende statische Analyse",
      "Technische Schulden",
      "Unsichere Web-Anwendungen",
      "Unklare Architektur in großen Systemen",
    ],
    recruiterTitle: "Profil für Recruiter",
    positioningLabel: "Primäre Positionierung",
    positioning: "Modernisierung und Stabilisierung geschäftskritischer PHP-Systeme mit klaren Typverträgen, belastbarer Verifikation und sicheren Enterprise-Integrationen.",
    assignmentLabel: "Typischer Einsatz",
    assignments: [
      "Gewachsene PHP-Codebases schrittweise entkoppeln",
      "PHPStan, Tests, CI/CD und Release-Sicherheit ausbauen",
      "LDAP/AD, M365/Exchange, PowerShell und AS/400 integrieren",
    ],
    role: "Rolle",
    employer: "Arbeitgeber",
    location: "Standort",
    suitableRoles: "Passende Rollen",
    faqTitle: "Häufige Fragen",
    faq: [
      {
        question: "Welche Systeme hat Lars Moelleken modernisiert?",
        answer: "Unter anderem ein zentrales IAM- und Berechtigungsportal bei REMONDIS IT Services (seit 2023), eine rund 20 Jahre alte Codebase bei IONOS (2023) sowie das E-Commerce- und CRM-System von MEERX.de mit etwa 10.000 PHP-Klassen und mehreren Millionen Artikeldatensätzen (2017 bis 2023).",
      },
      {
        question: "Für welche PHP-Projekte ist Lars Moelleken geeignet?",
        answer: "Großskalige Legacy-Modernisierung, typsichere Backend-Architektur, projektspezifische statische Analyse, Constraint-basierte Coding-Agent-Workflows, Performance-Optimierung und CI/CD-Aufbau für Entwicklungsteams in Deutschland.",
      },
    ],
    contactQuestion: "Wie kontaktiere ich Lars Moelleken für ein Projekt?",
    contact: ["Per E-Mail an", "oder über eines der Profile am Ende der Seite."],
    footerTitle: "Kontakt & Profile",
    updated: "Stand:",
  },
  en: {
    sections: "CV sections",
    headline: "PHP & Software Architect · Agent Engineering",
    navigation: [
      { target: "impact-heading", label: "Engineering Impact" },
      { target: "experience-heading", label: "Experience" },
      { target: "open_source", label: "Open Source" },
      { target: "cv-check", label: "CV Check" },
      { target: "skills-heading", label: "Skills" },
      { target: "faq-heading", label: "FAQ & Contact" },
    ],
    impactTitle: "Engineering Impact",
    impact: [
      { label: "Experience", value: "~20 years", detail: "PHP, backend, database, and Linux systems" },
      { label: "Quality", value: "PHPStan max", detail: "PHPUnit, Codeception, CI/CD, precise PHPDocs" },
      { label: "Enterprise", value: "IAM + M365", detail: "LDAP/AD, Exchange, PowerShell, and AS/400" },
    ],
    aboutTitle: "Who is Lars Moelleken?",
    experienceTitle: "Experience in Practice",
    educationTitle: "Education",
    personalTitle: "Languages & Personal Details",
    born: "Born",
    drivingLicense: "Driving licence",
    openSource: "Lars Moelleken has maintained open-source libraries for PHP for more than ten years. They focus on Unicode, security, type safety, backward compatibility and stable APIs. Such libraries are security-critical for any automated input and output of text, including the interfaces of language models.",
    openSourceNumbers: [
      { value: "Millions", label: "of installations of the libraries", source: PACKAGIST },
      { value: "130+", label: "public repositories, not counting forks", source: GITHUB },
      { value: "6,000+", label: "contributions per year", source: GITHUB },
    ],
    since: "since",
    source: "Source",
    projectsTitle: "Tools for Coding Agents and Code Quality",
    checkTitle: "CV Check: find hidden text",
    check: "Some CVs contain text that only machines read, for example white letters with orders to a recruiting AI. I measured on three language models how well that works, and built a tool from it: it shows hidden text in PDF and HTML files and looks up which lines mention a requirement.",
    checkPrivacy: "Runs in the browser. The file never leaves the computer.",
    checkAction: "Check a CV",
    skillsTitle: "Technical Focus Areas",
    publicationsTitle: "Publications",
    publications: [
      { title: "Guideline for Open Source Projects", event: "Webworker NRW 2015", year: "2015" },
      { title: "Open Source Workflow for Web Developers", event: "OpenRheinRuhr 2014", year: "2014" },
    ],
    organizationsTitle: "Organizations",
    organization: { name: "PHP-UG Düsseldorf", description: "PHP Usergroup Düsseldorf" },
    problemsTitle: "Typical Problems I Solve",
    problemsIntro: "If a company has any of these problems, Lars Moelleken can help:",
    problems: [
      "Legacy PHP codebases that have become hard to maintain",
      "Slow database queries",
      "Missing static analysis",
      "Technical debt",
      "Insecure web applications",
      "Unclear architecture in large systems",
    ],
    recruiterTitle: "Profile for Recruiters",
    positioningLabel: "Primary Positioning",
    positioning: "Modernizing and stabilizing business-critical PHP systems with explicit type contracts, robust verification, and secure enterprise integrations.",
    assignmentLabel: "Typical Assignment",
    assignments: [
      "Incrementally decouple mature PHP codebases",
      "Strengthen PHPStan, tests, CI/CD, and release safety",
      "Integrate LDAP/AD, M365/Exchange, PowerShell, and AS/400",
    ],
    role: "Role",
    employer: "Employer",
    location: "Location",
    suitableRoles: "Suitable Roles",
    faqTitle: "Frequently Asked Questions",
    faq: [
      {
        question: "Which systems has Lars Moelleken modernized?",
        answer: "Examples include a central IAM and authorization portal at REMONDIS IT Services (since 2023), an approximately 20-year-old codebase at IONOS (2023), and the e-commerce and CRM system of MEERX.de with around 10,000 PHP classes and several million product records (2017 to 2023).",
      },
      {
        question: "What kind of PHP projects is Lars Moelleken suited for?",
        answer: "Large-scale legacy modernization, type-safe backend architecture, project-specific static analysis, constraint-based coding-agent workflows, performance optimization, and CI/CD setup for development teams in Germany.",
      },
    ],
    contactQuestion: "How can I contact Lars Moelleken for a project?",
    contact: ["By email to", "or through one of the profiles at the end of the page."],
    footerTitle: "Contact & Profiles",
    updated: "As of",
  },
};
