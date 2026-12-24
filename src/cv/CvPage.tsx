import {
  AlertTriangle, ArrowRight, Code2, FileSearch, FileText, Lightbulb, Mail, Terminal, UserCheck, Users, Wrench, Zap, type LucideIcon,
} from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CV_2026, localizePeriod, type CvLocale } from "../cv2026";
import { LanguageSwitch } from "../LanguageSwitch";
import { formatDate, PAGES } from "../seo/pages";
import { CV_TEXTS } from "./texts";

const TAGS = ["Software Architect", "Agent Engineering", "PHP 8.x", "Value Objects & Enums", "PHPStan (max)", "Legacy Modernization", "LDAP/AD", "Remote"];
const ROLES = ["Senior PHP Developer", "Software Architect", "Backend Architect", "PHP Architect", "Agent Systems Engineer"];

const { person } = CV_2026;
const repository = (name: string) => `${person.github}/${name}`;

const CARD = "rounded-xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6";
const LABEL = "font-mono text-xs uppercase tracking-wide text-gray-600";
const BUTTON = "inline-flex w-full items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 sm:w-auto";
const DARK_LINK = "font-mono text-sm font-semibold text-blue-300 underline underline-offset-4 hover:text-blue-100";

interface SectionProps {
  readonly id: string;
  /** Older links lead to the headings, so these addresses stay as they are. */
  readonly headingId: string;
  readonly icon: LucideIcon;
  readonly title: string;
  readonly children: ReactNode;
}

function Section({ id, headingId, icon: Icon, title, children }: SectionProps) {
  return (
    <section id={id} aria-labelledby={headingId}>
      <h2 id={headingId} className="mb-8 flex items-center gap-3 text-2xl font-bold sm:text-3xl">
        <Icon className="h-8 w-8 shrink-0 text-blue-600" aria-hidden="true" />
        {title}
      </h2>
      {children}
    </section>
  );
}

const Tags = ({ items }: { readonly items: readonly string[] }) => (
  <ul className="flex flex-wrap gap-2">
    {items.map((item) => <li key={item} className="rounded-full border border-blue-100 bg-blue-50 px-3 py-1 font-mono text-xs text-blue-700">{item}</li>)}
  </ul>
);

const Bullets = ({ items, className }: { readonly items: readonly string[]; readonly className: string }) => (
  <ul className={`list-disc pl-5 ${className}`}>{items.map((item) => <li key={item}>{item}</li>)}</ul>
);

const Fact = ({ name, children }: { readonly name: string; readonly children: ReactNode }) => (
  <div><dt className={LABEL}>{name}</dt><dd className="text-lg font-medium text-gray-900">{children}</dd></div>
);

function CvPage({ locale }: { readonly locale: CvLocale }) {
  const texts = CV_TEXTS[locale];
  const [job] = CV_2026.experience;

  return (
    <>
      <LanguageSwitch page="cv" locale={locale} />

      <main>
        {/* Reader modes throw the introduction away unless "main" is part of its id. */}
        <header id="main-intro" className="page-header border-b pt-20 pb-12 sm:py-20 lg:py-24">
          <div className="page-header-backdrop" aria-hidden="true" />
          <div className="relative z-10 mx-auto max-w-4xl px-6 lg:px-8">
            <p className="mb-4 flex items-center gap-3 text-sm font-medium text-blue-700">
              <Terminal className="h-4 w-4 shrink-0" aria-hidden="true" />
              {person.tagline[locale]}
            </p>
            <h1 className="mb-6 text-3xl leading-tight font-extrabold tracking-tight text-gray-900 sm:text-5xl">
              {person.name} <br />
              <span id="role" className="text-blue-600">{texts.headline}</span>
            </h1>
            <p id="lead" className="mb-8 max-w-3xl text-xl leading-relaxed text-gray-700">{person.lead[locale]}</p>

            <nav aria-label={texts.sections} className="mb-8">
              <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
                {texts.navigation.map(({ target, label }) => (
                  <Fragment key={target}>
                    <a
                      href={`#${target}`}
                      className="inline-flex min-h-10 shrink-0 items-center rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold tracking-wide text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 sm:text-sm"
                    >
                      {label}
                    </a>{" "}
                  </Fragment>
                ))}
              </div>
            </nav>

            <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <a href={`mailto:${person.email}`} className={BUTTON}><Mail className="h-4 w-4" aria-hidden="true" />{person.email}</a>{" "}
              {person.profiles.slice(0, 2).map(({ label, url }) => <Fragment key={url}><a href={url} rel="me" className={BUTTON}>{label}</a>{" "}</Fragment>)}
            </div>

            <Tags items={TAGS} />
          </div>
        </header>

        <div className="mx-auto max-w-4xl space-y-16 px-4 py-12 sm:space-y-24 sm:px-6 sm:py-16 lg:px-8">
          <Section id="impact" headingId="impact-heading" icon={Zap} title={texts.impactTitle}>
            <dl className="grid gap-4 md:grid-cols-3">
              {texts.impact.map(({ label, value, detail }) => (
                <div key={label} className={CARD}>
                  <dt className={LABEL}>{label}</dt>
                  <dd className="mt-1 text-2xl font-bold text-gray-900">{value}</dd>
                  <dd className="mt-2 text-sm text-gray-600">{detail}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section id="about" headingId="about-heading" icon={UserCheck} title={texts.aboutTitle}>
            <p className={`${CARD} text-lg leading-relaxed text-gray-700 sm:p-8`}>{person.summary[locale]}</p>
          </Section>

          <Section id="experience" headingId="experience-heading" icon={FileText} title={texts.experienceTitle}>
            <div className="space-y-8 border-l-2 border-blue-200 pl-6">
              {CV_2026.experience.map((entry) => (
                <article key={entry.period}>
                  <h3 className="text-xl font-bold text-gray-900">{entry.title[locale]}</h3>
                  <p className="font-medium text-blue-700">{entry.company} · {localizePeriod(entry.period, locale)}</p>
                  {"context" in entry && entry.context ? <p className="mb-2 text-sm text-gray-600 italic">{entry.context[locale]}</p> : null}
                  <Bullets items={entry.bullets.map((bullet) => bullet[locale])} className="space-y-1 text-sm text-gray-700" />
                </article>
              ))}
            </div>
            <div className="mt-8 grid gap-4 md:grid-cols-2">
              <article className={CARD}>
                <h3 className="text-lg font-bold text-gray-900">{texts.educationTitle}</h3>
                <dl className="mt-3 space-y-3">
                  {CV_2026.education.map(({ period, qualification }) => (
                    <div key={period}>
                      <dt className="font-mono text-sm font-semibold text-blue-700">{period}</dt>
                      <dd className="text-sm text-gray-700">{qualification[locale]}</dd>
                    </div>
                  ))}
                </dl>
              </article>
              <article className={CARD}>
                <h3 className="text-lg font-bold text-gray-900">{texts.personalTitle}</h3>
                <dl className="mt-3 space-y-3 text-sm text-gray-700">
                  {[
                    ...CV_2026.languages.map(({ label, level }) => [label[locale], level[locale]]),
                    [texts.born, CV_2026.personal.born[locale]],
                    [texts.drivingLicense, CV_2026.personal.drivingLicense[locale]],
                  ].map(([name, value]) => <div key={name}><dt className="inline font-semibold">{name}:</dt> <dd className="inline">{value}</dd></div>)}
                </dl>
              </article>
            </div>
          </Section>

          <Section id="open_source" headingId="oss-heading" icon={Code2} title="Open Source">
            <div className="space-y-8 rounded-2xl bg-gray-900 p-5 text-white sm:p-8">
              <p className="text-lg text-gray-200">{texts.openSource}</p>
              <ul className="grid gap-4 sm:grid-cols-3">
                {texts.openSourceNumbers.map(({ value, label, source }) => (
                  <li key={label} className="rounded-xl bg-gray-800 p-4 text-center">
                    <strong className="block text-2xl font-bold text-blue-300">{value}</strong>{" "}
                    <span className="mt-1 block text-xs text-gray-300">{label} (<a className="underline hover:text-white" href={source.url}>{source.text}</a>)</span>
                  </li>
                ))}
              </ul>
              <ul className="grid gap-4 sm:grid-cols-2">
                {CV_2026.libraries.map((library) => (
                  <li key={library.name} data-project={library.name} className="space-y-2 rounded-lg border border-gray-700 bg-gray-800 p-5">
                    <h3 className="flex flex-wrap items-baseline justify-between gap-2">
                      <a className={DARK_LINK} href={repository(library.name)}>{library.name}</a>{" "}
                      <span className="text-xs font-normal text-gray-300">{texts.since} {library.since}</span>
                    </h3>
                    <p className="text-sm leading-relaxed text-gray-200">{library.description[locale]}</p>
                    {"source" in library ? <a className="text-sm text-gray-200 underline hover:text-white" href={library.source}>{texts.source}</a> : null}
                  </li>
                ))}
              </ul>
              <div>
                <h3 className="mb-4 text-xl font-bold">{texts.projectsTitle}</h3>
                <ul className="grid gap-4 sm:grid-cols-2">
                  {CV_2026.projects.map(({ label, description, repositories }) => (
                    <li key={label.en} data-project={label[locale]} className="space-y-2 rounded-lg border border-gray-700 bg-gray-800 p-5">
                      <h4 className="font-semibold">{label[locale]}</h4>
                      <p className="text-sm leading-relaxed text-gray-200">{description[locale]}</p>
                      <ul className="flex flex-wrap gap-x-4 gap-y-1">
                        {repositories.map((name) => <li key={name}><a className={DARK_LINK} href={repository(name)}>{name}</a></li>)}
                      </ul>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Section>

          <Section id="cv-check" headingId="cv-check-heading" icon={FileSearch} title={texts.checkTitle}>
            <div className={`${CARD} sm:p-8`}>
              <p className="mb-4 text-lg leading-relaxed text-gray-700">{texts.check}</p>
              <p className="mb-6 text-gray-600">{texts.checkPrivacy}</p>
              <a
                href={new URL(PAGES.check[locale].url).pathname}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                {texts.checkAction}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          </Section>

          <Section id="skills" headingId="skills-heading" icon={Wrench} title={texts.skillsTitle}>
            <dl className="grid gap-4 sm:grid-cols-2">
              {[
                ...CV_2026.technologyGroups.map(({ label, technologies }) => [label[locale], technologies] as const),
                [CV_2026.collaboration.label[locale], CV_2026.collaboration.topics] as const,
              ].map(([label, topics]) => (
                <div key={label} data-skills={label} className={`${CARD} sm:last:odd:col-span-2`}>
                  <dt className="mb-2 text-lg font-semibold">{label}</dt>
                  <dd className="text-gray-700">{topics.join(", ")}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section id="publications" headingId="publications-heading" icon={FileText} title={texts.publicationsTitle}>
            <ul className="space-y-4">
              {texts.publications.map(({ title, event, year }) => (
                <li key={title} className={`${CARD} flex items-start gap-4`}>
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-sm font-bold text-blue-700" aria-hidden="true">{year}</span>
                  <div>
                    <h3 className="font-semibold text-gray-900">{title}</h3>
                    <p className="text-sm text-blue-700">{event}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Section>

          <Section id="organizations" headingId="orgs-heading" icon={Users} title={texts.organizationsTitle}>
            <div className={`${CARD} inline-block`}>
              <h3 className="font-semibold text-gray-900">{texts.organization.name}</h3>
              <p className="text-sm text-gray-600">{texts.organization.description}</p>
            </div>
          </Section>

          <Section id="problems" headingId="problems-heading" icon={AlertTriangle} title={texts.problemsTitle}>
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:p-8">
              <p className="mb-6 font-medium text-amber-900">{texts.problemsIntro}</p>
              <Bullets items={texts.problems} className="grid gap-x-8 gap-y-3 text-amber-900 sm:grid-cols-2" />
            </div>
          </Section>

          <Section id="recruiter_profile" headingId="recruiter-heading" icon={UserCheck} title={texts.recruiterTitle}>
            <div className="grid gap-4 md:grid-cols-2">
              <article className={CARD}>
                <h3 className={LABEL}>{texts.positioningLabel}</h3>
                <p className="mt-1 text-xl font-bold text-gray-900">{job.title[locale]}</p>
                <p className="mt-2 text-sm text-gray-700">{texts.positioning}</p>
              </article>
              <article className={CARD}>
                <h3 className={LABEL}>{texts.assignmentLabel}</h3>
                <Bullets items={texts.assignments} className="mt-2 space-y-1 text-sm text-gray-700" />
              </article>
              <dl className={`${CARD} space-y-4`}>
                <Fact name="Name">{person.name} ({person.alias})</Fact>
                <Fact name={texts.role}>{person.headline}</Fact>
                <Fact name={texts.employer}>{job.company}</Fact>
                <Fact name={texts.location}>{person.location[locale]}</Fact>
              </dl>
              <article className={CARD}>
                <h3 className={`${LABEL} mb-3`}>{texts.suitableRoles}</h3>
                <Tags items={ROLES} />
              </article>
            </div>
          </Section>

          <Section id="faq_contact" headingId="faq-heading" icon={Lightbulb} title={texts.faqTitle}>
            <div className="space-y-4">
              {[
                ...texts.faq,
                { question: texts.contactQuestion, answer: <>{texts.contact[0]} <a className="text-blue-700 underline" href={`mailto:${person.email}`}>{person.email}</a> {texts.contact[1]}</> },
              ].map(({ question, answer }) => (
                <article key={question} className={CARD}>
                  <h3 className="mb-2 text-lg font-semibold text-gray-900">{question}</h3>
                  <p className="leading-relaxed text-gray-700">{answer}</p>
                </article>
              ))}
            </div>
          </Section>
        </div>
      </main>

      <footer id="contact" className="mt-12 bg-gray-900 px-6 py-16 text-center text-white">
        <h2 className="mb-6 text-2xl font-bold">{texts.footerTitle}</h2>
        <ul className="mx-auto flex max-w-2xl flex-wrap justify-center gap-x-6 gap-y-3 text-gray-200">
          {[{ label: person.email, url: `mailto:${person.email}` }, ...person.profiles].map(({ label, url }) => (
            <li key={url}><a href={url} rel="me" className="underline underline-offset-4 hover:text-white">{label}</a></li>
          ))}
        </ul>
        <p className="mt-10 text-sm text-gray-300">{texts.updated} <time dateTime={CV_2026.updated}>{formatDate(CV_2026.updated, locale)}</time></p>
      </footer>
    </>
  );
}

/** The whole CV as plain HTML. Visitors, search engines and AI assistants all get the same page. */
export const renderCvPage = (locale: CvLocale): string => renderToStaticMarkup(<CvPage locale={locale} />);
