import type { CvLocale } from "../cv2026";

interface CvTexts {
  readonly sections: string;
  readonly navigation: readonly { readonly target: string; readonly label: string }[];
  readonly impactTitle: string;
  readonly impact: {
    readonly installs: (packages: number, day: string) => { readonly label: string; readonly detail: string };
    readonly laravel: { readonly value: string; readonly label: string; readonly detail: string };
    readonly versions: { readonly value: string; readonly label: string; readonly detail: string };
    readonly agents: { readonly value: string; readonly label: string; readonly detail: string };
  };
  readonly aboutTitle: string;
  readonly caseStudiesTitle: string;
  readonly caseStudyParts: Readonly<Record<"problem" | "decision" | "implementation" | "outcome" | "limits", string>>;
  readonly sources: string;
  readonly internal: string;
  readonly experienceTitle: string;
  readonly openSourceTitle: string;
  readonly openSource: (day: string) => string;
  readonly installs: string;
  readonly since: string;
  readonly source: string;
  readonly projectsTitle: string;
  readonly skillsTitle: string;
  readonly publicationsTitle: string;
  readonly experimentsTitle: string;
  readonly experiments: string;
  readonly checkTitle: string;
  readonly check: string;
  readonly talks: readonly { readonly title: string; readonly event: string }[];
  readonly educationTitle: string;
  readonly qualificationsTitle: string;
  readonly personalTitle: string;
  readonly location: string;
  readonly remote: string;
  readonly suitableRoles: string;
  readonly userGroup: string;
  readonly born: string;
  readonly drivingLicense: string;
  readonly footerTitle: string;
  readonly updated: string;
}

/** The words around the facts. The facts themselves are in `cv2026.ts`. */
export const CV_TEXTS: Record<CvLocale, CvTexts> = {
  de: {
    sections: "Abschnitte des Lebenslaufs",
    navigation: [
      { target: "impact-heading", label: "Ergebnisse" },
      { target: "case-studies-heading", label: "Fallstudien" },
      { target: "experience-heading", label: "Berufserfahrung" },
      { target: "oss-heading", label: "Open Source" },
      { target: "skills-heading", label: "Kenntnisse" },
      { target: "contact", label: "Kontakt" },
    ],
    impactTitle: "Ausgewählte Ergebnisse",
    impact: {
      installs: (packages, day) => ({ label: "Installationen meiner PHP-Pakete", detail: `Summe aller ${packages} voku-Pakete auf Packagist, Stand ${day}. Zählt auch Build-Server mit, also keine Nutzer.` }),
      laravel: { value: "Laravel 7+", label: "enthält portable-ascii", detail: "Das Framework setzt die Bibliothek seit Version 7 vom März 2020 voraus." },
      versions: { value: "PHP 7.1 bis 8.6", label: "mit einer Codebase", detail: "portable-utf8 läuft bei jeder Änderung durch Tests auf elf PHP-Versionen." },
      agents: { value: "−23 %", label: "Input-Tokens je gelöster Aufgabe", detail: "agent-loop, 12 von 12 Korrekturen richtig wie zuvor. Kleine Stichprobe, Grenzen in der Fallstudie." },
    },
    aboutTitle: "Wie ich arbeite",
    caseStudiesTitle: "Fallstudien",
    caseStudyParts: { problem: "Problem", decision: "Entscheidung", implementation: "Umsetzung", outcome: "Ergebnis", limits: "Grenzen" },
    sources: "Nachweise",
    internal: "Internes System: eigene Angaben, von außen nicht überprüfbar.",
    experienceTitle: "Berufserfahrung",
    openSourceTitle: "Ausgewählte Open-Source-Projekte",
    openSource: (day) => `Seit 2013 pflege ich Bibliotheken für PHP, vor allem für Unicode, Sicherheit und Typen. Installationen laut Packagist, Stand ${day}.`,
    installs: "Installationen",
    since: "seit",
    source: "Quelle",
    projectsTitle: "Werkzeuge für Coding-Agenten und Codequalität",
    skillsTitle: "Fachliche Schwerpunkte",
    publicationsTitle: "Forschung & Vorträge",
    experimentsTitle: "Experimente mit Coding-Agenten",
    experiments: "Versuchspläne, Rohdaten und Auswertungen zu agent-loop, auch dort, wo sich kein Nutzen zeigte.",
    checkTitle: "CV-Check",
    check: "Eigenes Projekt, getrennt von diesem Lebenslauf: ein Werkzeug, das versteckten Text in PDF- und HTML-Dateien zeigt, mit der Messreihe dazu.",
    talks: [
      { title: "Guideline für Open Source Projekte", event: "Vortrag, Webworker NRW 2015" },
      { title: "Open Source Workflow für Webdeveloper", event: "Vortrag, OpenRheinRuhr 2014" },
    ],
    educationTitle: "Ausbildung & Persönliches",
    qualificationsTitle: "Ausbildung",
    personalTitle: "Persönliche Angaben",
    location: "Standort",
    remote: "auch remote",
    suitableRoles: "Passende Rollen",
    userGroup: "Usergroup",
    born: "Geboren",
    drivingLicense: "Führerschein",
    footerTitle: "Kontakt & Profile",
    updated: "Stand:",
  },
  en: {
    sections: "CV sections",
    navigation: [
      { target: "impact-heading", label: "Impact" },
      { target: "case-studies-heading", label: "Case Studies" },
      { target: "experience-heading", label: "Experience" },
      { target: "oss-heading", label: "Open Source" },
      { target: "skills-heading", label: "Expertise" },
      { target: "contact", label: "Contact" },
    ],
    impactTitle: "Selected Engineering Impact",
    impact: {
      installs: (packages, day) => ({ label: "installations of my PHP packages", detail: `Sum of all ${packages} voku packages on Packagist as of ${day}. Includes build servers, so it is not a number of users.` }),
      laravel: { value: "Laravel 7+", label: "includes portable-ascii", detail: "The framework has required the library since version 7 of March 2020." },
      versions: { value: "PHP 7.1 to 8.6", label: "from one codebase", detail: "Every change to portable-utf8 is tested on eleven PHP versions." },
      agents: { value: "−23%", label: "input tokens per finished task", detail: "agent-loop, with 12 of 12 fixes correct as before. A small sample, limits in the case study." },
    },
    aboutTitle: "How I Work",
    caseStudiesTitle: "Case Studies",
    caseStudyParts: { problem: "Problem", decision: "Decision", implementation: "Implementation", outcome: "Outcome", limits: "Limitations" },
    sources: "Evidence",
    internal: "Internal system: my own account, which cannot be checked from outside.",
    experienceTitle: "Professional Experience",
    openSourceTitle: "Selected Open Source Projects",
    openSource: (day) => `Since 2013 I have maintained libraries for PHP, mainly for Unicode, security and types. Installations according to Packagist as of ${day}.`,
    installs: "installations",
    since: "since",
    source: "Source",
    projectsTitle: "Tools for Coding Agents and Code Quality",
    skillsTitle: "Technical Expertise",
    publicationsTitle: "Research & Talks",
    experimentsTitle: "Experiments with coding agents",
    experiments: "Test plans, raw data and results for agent-loop, including those that showed no benefit.",
    checkTitle: "CV Check",
    check: "A project of its own, separate from this CV: a tool that shows hidden text in PDF and HTML files, with the measurements behind it.",
    talks: [
      { title: "Guideline for Open Source Projects", event: "Talk, Webworker NRW 2015" },
      { title: "Open Source Workflow for Web Developers", event: "Talk, OpenRheinRuhr 2014" },
    ],
    educationTitle: "Education & Personal Details",
    qualificationsTitle: "Education",
    personalTitle: "Personal Details",
    location: "Location",
    remote: "remote possible",
    suitableRoles: "Suitable roles",
    userGroup: "User group",
    born: "Born",
    drivingLicense: "Driving licence",
    footerTitle: "Contact & Profiles",
    updated: "As of",
  },
};
