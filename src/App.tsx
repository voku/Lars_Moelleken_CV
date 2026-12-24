import {
  CheckCircle2,
  Code2,
  Database,
  FileText,
  Globe,
  Server,
  ShieldCheck,
  Terminal,
  UserCheck,
  Wrench,
  Zap,
} from "lucide-react";
import { type CSSProperties, useEffect } from "react";
import { CvCheckSection } from "./components/cv/CvCheckSection";
import { CvEvidenceSection } from "./components/cv/CvEvidenceSection";
import { ExperienceTimeline } from "./components/cv/ExperienceTimeline";
import { GeoFaqSection } from "./components/cv/GeoFaqSection";
import { ImpactMetrics } from "./components/cv/ImpactMetrics";
import { LanguageSwitch } from "./components/cv/LanguageSwitch";
import { OrganizationsSection } from "./components/cv/OrganizationsSection";
import { ProblemsSection } from "./components/cv/ProblemsSection";
import { PublicationsSection } from "./components/cv/PublicationsSection";
import { RecruiterProfileSection } from "./components/cv/RecruiterProfileSection";
import { StandardFooter } from "./components/cv/StandardFooter";
import { useCvCopy, useCvLocale } from "./components/cv/copy";
import type { LocalizedText } from "./webmcp/profileData";
import { PROFILE_DATA, getContactChannel } from "./webmcp/profileData";
import { createPublicProfileDataUri, getPublicProfileExport } from "./webmcp/profileTools";
import { registerProfileTools } from "./webmcp/registerProfileTools";

const PUBLIC_PROFILE_JSON = JSON.stringify(getPublicProfileExport(), null, 2);
const PUBLIC_PROFILE_JSON_URI = createPublicProfileDataUri();
const GITHUB_CHANNEL = getContactChannel("github");
const LINKEDIN_CHANNEL = getContactChannel("linkedin");
const HEADER_ARTWORK = {
  "--mobile-bg": `url(${import.meta.env.BASE_URL}header-standard-mobile.svg)`,
  "--desktop-bg": `url(${import.meta.env.BASE_URL}header-standard-desktop.svg)`,
} as CSSProperties;

function getLocalizedText(text: LocalizedText, locale: "de" | "en"): string {
  return text[locale] ?? text.en;
}

function formatProjectDate(since: string): string {
  return since.replace(/^(\d{4})-(\d{2})$/, (_, y, m) => `${m}/${y}`);
}

export default function App() {
  const copy = useCvCopy();
  const { locale } = useCvLocale();

  useEffect(() => registerProfileTools(), []);

  return (
    <div className="landing-shell min-h-screen font-sans selection:bg-blue-200">
      <script
        type="application/json"
        id="cv-profile-public-data"
        dangerouslySetInnerHTML={{ __html: PUBLIC_PROFILE_JSON }}
      />
      <LanguageSwitch />

      <header className="page-header border-b pt-20 pb-12 sm:py-20 lg:py-24" style={HEADER_ARTWORK}>
        <div className="page-header-backdrop" aria-hidden="true" />
        <div className="relative z-10 max-w-4xl mx-auto px-6 lg:px-8">
          <div className="flex items-center gap-3 mb-4 text-sm font-mono text-blue-600 uppercase tracking-wider">
            <Terminal className="w-4 h-4" />
            <span>Profile: Active</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-gray-900 mb-6 leading-tight">
            Lars Moelleken <br />
            <span className="text-blue-600">{copy.pageHeader.titleAccent}</span>
          </h1>
          <p className="text-xl sm:text-2xl text-gray-600 leading-relaxed mb-8 max-w-3xl">
            {copy.pageHeader.subtitle}
          </p>

          <nav aria-label={copy.navigation.label} className="mb-8">
            <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
              {copy.navigation.items.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="inline-flex min-h-10 shrink-0 items-center rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold tracking-wide text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 sm:text-sm"
                >
                  <span className="sm:hidden">{item.shortLabel}</span>
                  <span className="hidden sm:inline">{item.label}</span>
                </a>
              ))}
            </div>
          </nav>

          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3 mb-8">
            <a
              href={PUBLIC_PROFILE_JSON_URI}
              download="lars-moelleken-profile.json"
              className="inline-flex w-full sm:w-auto justify-center items-center gap-2 rounded-lg border border-blue-300 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-100"
            >
              <FileText className="h-4 w-4" />
              Public Profile JSON
            </a>

            <a
              href={GITHUB_CHANNEL?.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full sm:w-auto justify-center items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
            >
              <Code2 className="h-4 w-4" />
              GitHub
            </a>

            <a
              href={LINKEDIN_CHANNEL?.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full sm:w-auto justify-center items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
            >
              <Globe className="h-4 w-4" />
              LinkedIn
            </a>
          </div>

          <p className="text-sm text-blue-700 mb-8 max-w-3xl font-medium">
            {copy.pageHeader.availability}
          </p>

          <div className="grid sm:grid-cols-2 gap-4 text-gray-700 mb-10">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-green-600 mt-0.5 shrink-0" />
              <span>{copy.pageHeader.bullet1}</span>
            </div>
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-green-600 mt-0.5 shrink-0" />
              <span>{copy.pageHeader.bullet2}</span>
            </div>
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-green-600 mt-0.5 shrink-0" />
              <span>{copy.pageHeader.bullet3}</span>
            </div>
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-green-600 mt-0.5 shrink-0" />
              <span>{copy.pageHeader.bullet4}</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              "Software Architect",
              "Agent Engineering",
              "PHP 8.x",
              "Value Objects & Enums",
              "PHPStan (max)",
              "Legacy Modernization",
              "LDAP/AD",
              "Remote",
            ].map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center px-3 py-1 rounded-full text-xs font-mono bg-blue-50 text-blue-700 border border-blue-100"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-16 sm:space-y-24">
        {/* Engineering Impact */}
        <section id="impact" aria-labelledby="impact-heading">
          <h2 id="impact-heading" className="text-3xl font-bold mb-4 flex items-center gap-3">
            <Zap className="w-8 h-8 text-blue-600" />
            {copy.engineeringImpact.heading}
          </h2>
          <p className="text-blue-700 font-medium mb-6">{copy.engineeringImpact.trustSignal}</p>
          <ImpactMetrics />
          <div className="mt-6 bg-white p-6 rounded-xl shadow-sm border border-gray-100">
            <ul className="space-y-3 text-gray-700">
              {[
                copy.engineeringImpact.bullet2,
                copy.engineeringImpact.bullet3,
                copy.engineeringImpact.bullet6,
              ].map((b) => (
                <li key={b} className="flex items-start gap-2">
                  <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Wer ist Lars Moelleken */}
        <section id="about" aria-labelledby="about-heading">
          <h2 id="about-heading" className="text-3xl font-bold mb-8 flex items-center gap-3">
            <UserCheck className="w-8 h-8 text-blue-600" />
            {copy.aboutSection.heading}
          </h2>
          <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-100">
            <p className="text-lg text-gray-700 leading-relaxed mb-6">
              {copy.aboutSection.description}
            </p>
            <ul className="space-y-3 text-gray-600">
              <li className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-blue-600" />
                {copy.aboutSection.bullet1}
              </li>
              <li className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-blue-600" />
                {copy.aboutSection.bullet2}
              </li>
              <li className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-blue-600" />
                {copy.aboutSection.bullet3}
              </li>
              <li className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-blue-600" />
                {copy.aboutSection.bullet4}
              </li>
              <li className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-blue-600" />
                {copy.aboutSection.bullet5}
              </li>
            </ul>
          </div>
        </section>

        {/* Erfahrung in der Praxis */}
        <section id="experience" aria-labelledby="experience-heading">
          <h2 id="experience-heading" className="text-3xl font-bold mb-8 flex items-center gap-3">
            <FileText className="w-8 h-8 text-blue-600" />
            {copy.experienceSection.heading}
          </h2>
          <div className="space-y-6">
            <ExperienceTimeline />
            <CvEvidenceSection sections={["education", "personal"]} />
          </div>
        </section>

        {/* Open Source */}
        <section id="open_source" aria-labelledby="oss-heading">
          <h2 id="oss-heading" className="text-3xl font-bold mb-8 flex items-center gap-3">
            <Code2 className="w-8 h-8 text-blue-600" />
            Open Source
          </h2>
          <div className="bg-gray-900 text-white p-8 rounded-2xl space-y-8">
            <p className="text-lg text-gray-300">
              {copy.openSourceSection.description}
            </p>

            {/* OSS Metrics */}
            <div>
              <h3 className="text-sm font-mono uppercase tracking-widest text-gray-400 mb-4">{copy.openSourceSection.metricsHeading}</h3>
              <div className="grid sm:grid-cols-3 gap-4">
                <div className="bg-gray-800 rounded-xl p-4 text-center">
                  <p className="text-2xl font-extrabold text-blue-400">{copy.openSourceSection.metric1Value}</p>
                  <p className="text-xs text-gray-400 mt-1">{copy.openSourceSection.metric1Label}</p>
                </div>
                <div className="bg-gray-800 rounded-xl p-4 text-center">
                  <p className="text-2xl font-extrabold text-blue-400">{copy.openSourceSection.metric2Value}</p>
                  <p className="text-xs text-gray-400 mt-1">{copy.openSourceSection.metric2Label}</p>
                </div>
                <div className="bg-gray-800 rounded-xl p-4 text-center">
                  <p className="text-2xl font-extrabold text-blue-400">{copy.openSourceSection.metric3Value}</p>
                  <p className="text-xs text-gray-400 mt-1">{copy.openSourceSection.metric3Label}</p>
                </div>
              </div>
            </div>

            {/* Projects with descriptions */}
            <div className="grid sm:grid-cols-2 gap-4">
              {PROFILE_DATA.projects.map(({ name, slug, since, shortDescription, whyItMatters }) => (
                <div key={slug} className="bg-gray-800 p-5 rounded-lg border border-gray-700 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm text-blue-400 font-semibold">{name}</span>
                    {since && <span className="text-gray-500 text-xs">{formatProjectDate(since)} – {copy.openSourceSection.today}</span>}
                  </div>
                  {shortDescription && (
                    <p className="text-gray-300 text-sm leading-relaxed">
                      {getLocalizedText(shortDescription, locale)}
                    </p>
                  )}
                  {whyItMatters && (
                    <p className="text-gray-400 text-xs leading-relaxed italic">
                      {getLocalizedText(whyItMatters, locale)}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>

        <CvCheckSection />

        {/* Fachliche Schwerpunkte */}
        <section id="skills" aria-labelledby="skills-heading">
          <h2 id="skills-heading" className="text-3xl font-bold mb-8 flex items-center gap-3">
            <Wrench className="w-8 h-8 text-blue-600" />
            {copy.skillsSection.heading}
          </h2>
          <div className="grid sm:grid-cols-2 gap-6">
            <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
              <div className="flex items-center gap-3 mb-4">
                <Server className="w-6 h-6 text-gray-700" />
                <h3 className="text-lg font-semibold">{copy.skillsSection.backendTitle}</h3>
              </div>
              <ul className="space-y-2 text-gray-600 font-mono text-sm">
                <li>PHP 8.x / PHP 8.2 / PHP 8.3</li>
                <li>Value Objects / Enums / {locale === "de" ? "typisierte APIs" : "typed APIs"}</li>
                <li>REST APIs</li>
                <li>MariaDB / MySQL / SQL</li>
                <li>Composer / Dependency Management</li>
                <li>Git / Version Control</li>
                <li>Bash / Perl</li>
              </ul>
            </div>

            <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
              <div className="flex items-center gap-3 mb-4">
                <Database className="w-6 h-6 text-gray-700" />
                <h3 className="text-lg font-semibold">{copy.skillsSection.architectureTitle}</h3>
              </div>
              <ul className="space-y-2 text-gray-600 font-mono text-sm">
                <li>agent-loop / agent-kanban / agent-session / agent-recall-compiler</li>
                <li>{locale === "de" ? "Constraint- statt Prompt-getriebene Workflows" : "Constraint-driven instead of prompt-driven workflows"}</li>
                <li>Docker Compose / CI/CD / GitLab CI / Jenkins</li>
                <li>{locale === "de" ? "Projektspezifische PHPStan-Regeln als Guardrails" : "Project-specific PHPStan rules as guardrails"}</li>
                <li>Monolith Migration / Legacy Modernization</li>
                <li>Linux / Apache / Sentry / Syslog</li>
              </ul>
            </div>

            <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
              <div className="flex items-center gap-3 mb-4">
                <Code2 className="w-6 h-6 text-gray-700" />
                <h3 className="text-lg font-semibold">{copy.skillsSection.qualityTitle}</h3>
              </div>
              <ul className="space-y-2 text-gray-600 font-mono text-sm">
                <li>PHPStan (max) — Definition of Done</li>
                <li>PHPUnit / Codeception</li>
                <li>Rector / Automated Refactoring</li>
                <li>php-cs-fixer / Code Style</li>
                <li>Precise PHPDocs</li>
                <li>OOP / SOLID / Clean Code</li>
                <li>Code Review / Pair Programming</li>
              </ul>
            </div>

            <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
              <div className="flex items-center gap-3 mb-4">
                <ShieldCheck className="w-6 h-6 text-gray-700" />
                <h3 className="text-lg font-semibold">{copy.skillsSection.securityTitle}</h3>
              </div>
              <ul className="space-y-2 text-gray-600 font-mono text-sm">
                <li>{copy.skillsSection.securityItem1}</li>
                <li>{copy.skillsSection.securityItem2}</li>
                <li>LDAP/AD / M365 / Exchange / PowerShell / AS/400</li>
                <li>Team Lead / Senior Developer</li>
                <li>Mentoring / Technical Coaching</li>
                <li>Performance Optimization / Profiling</li>
              </ul>
            </div>
          </div>
        </section>

        <PublicationsSection />

        <OrganizationsSection />

        <ProblemsSection />

        <RecruiterProfileSection />

        <GeoFaqSection />
      </main>

      <StandardFooter />
    </div>
  );
}
