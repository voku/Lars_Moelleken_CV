import { ClipboardCheck, Code2, Compass, FileText, FlaskConical, GraduationCap, Mail, Wrench, Zap, type LucideIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CV_2026, localizePeriod, type CvCaseStudy, type CvLocale } from "../cv2026";
import { LanguageSwitch } from "../LanguageSwitch";
import { formatDate, PAGES } from "../seo/pages";
import { CV_TEXTS } from "./texts";

const FOCUS = ["Legacy Modernization", "Enterprise Integration", "Open Source", "Agent Engineering"];
export const CASE_STUDY_PARTS = ["problem", "decision", "implementation", "outcome", "limits"] as const;

const { person, packagist, caseStudies } = CV_2026;
const repository = (name: string) => `${person.github}/${name}`;
const packageUrl = (name: string) => `${packagist.url}${name.toLowerCase()}`;
/** 564037622 becomes "564 Mio." or "564M". */
const formatCount = (count: number, locale: CvLocale) => new Intl.NumberFormat(locale, { notation: "compact", maximumSignificantDigits: 3 }).format(count);

const CARD = "rounded-xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6";
const LINK = "font-medium text-blue-700 underline underline-offset-4 hover:text-blue-900";
const BUTTON = "inline-flex w-full items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 sm:w-auto";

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
      <h2 id={headingId} className="mb-6 flex items-center gap-3 text-2xl font-bold sm:mb-8 sm:text-3xl">
        <Icon className="h-8 w-8 shrink-0 text-blue-600" aria-hidden="true" />
        {title}
      </h2>
      {children}
    </section>
  );
}

function CaseStudy({ study, locale }: { readonly study: CvCaseStudy; readonly locale: CvLocale }) {
  const texts = CV_TEXTS[locale];
  return (
    <article id={study.id} className={`${CARD} sm:p-8`}>
      <h3 className="text-xl font-bold text-gray-900">{study.title[locale]}</h3>
      <p className="mt-1 font-medium text-blue-700">{study.context[locale]}</p>
      <dl className="mt-5 space-y-4">
        {CASE_STUDY_PARTS.map((part) => (
          <div key={part} className="sm:grid sm:grid-cols-[8.5rem_1fr] sm:gap-4">
            <dt className="font-semibold text-gray-900">{texts.caseStudyParts[part]}</dt>
            <dd className={`leading-relaxed ${part === "outcome" ? "font-medium text-gray-900" : "text-gray-700"}`}>{study[part][locale]}</dd>
          </div>
        ))}
        <div className="border-t border-gray-200 pt-4 text-sm sm:grid sm:grid-cols-[8.5rem_1fr] sm:gap-4">
          <dt className="font-semibold text-gray-900">{texts.sources}</dt>
          <dd className="text-gray-700">
            <ul className="flex flex-wrap gap-x-5 gap-y-2">
              {study.sources.map(({ label, url }) => <li key={url}><a className={LINK} href={url}>{label[locale]}</a></li>)}
            </ul>
          </dd>
        </div>
      </dl>
    </article>
  );
}

function CvPage({ locale }: { readonly locale: CvLocale }) {
  const texts = CV_TEXTS[locale];
  const counted = formatDate(packagist.asOf, locale);
  const caseSource = (id: string, index: number) => caseStudies.find((study) => study.id === id)!.sources[index]!.url;
  const impact = [
    { value: formatCount(packagist.installs, locale), ...texts.impact.installs(packagist.packages, counted), url: packagist.url },
    { ...texts.impact.laravel, url: caseSource("case-libraries", 2) },
    { ...texts.impact.versions, url: caseSource("case-libraries", 0) },
    { ...texts.impact.agents, url: caseSource("case-agents", 0) },
  ];
  const personal = [
    [texts.location, `${person.location[locale]} (${texts.remote})`],
    [texts.suitableRoles, CV_2026.suitableRoles.join(", ")],
    ...CV_2026.languages.map(({ label, level }) => [label[locale], level[locale]] as const),
    [texts.userGroup, "PHP-UG Düsseldorf"],
    [texts.born, CV_2026.personal.born[locale]],
    [texts.drivingLicense, CV_2026.personal.drivingLicense[locale]],
  ];

  return (
    <>
      <LanguageSwitch page="cv" locale={locale} />

      <main>
        {/* Reader modes throw the introduction away unless "main" is part of its id. */}
        <header id="main-intro" className="page-header border-b pt-20 pb-12 sm:py-20">
          <div className="page-header-backdrop" aria-hidden="true" />
          <div className="relative z-10 mx-auto max-w-4xl px-6 lg:px-8">
            <h1 className="text-4xl leading-tight font-extrabold tracking-tight text-gray-900 sm:text-5xl">
              {person.name}{" "}
              <span id="role" className="mt-2 block text-2xl leading-tight text-blue-700 sm:text-3xl">{person.headline}</span>
            </h1>
            <p className="mt-6 text-xl leading-snug font-semibold text-gray-900 sm:text-3xl">{person.tagline[locale]}</p>
            <p id="lead" className="mt-4 max-w-3xl text-lg leading-relaxed text-gray-700">{person.lead[locale]}</p>
            <ul className="mt-6 flex flex-wrap gap-2">
              {FOCUS.map((item) => <li key={item} className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-medium text-blue-800">{item}</li>)}
            </ul>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <a href={`mailto:${person.email}`} className={BUTTON}><Mail className="h-4 w-4" aria-hidden="true" />{person.email}</a>{" "}
              {person.profiles.slice(0, 2).map(({ label, url }) => <Fragment key={url}><a href={url} rel="me" className={BUTTON}>{label}</a>{" "}</Fragment>)}
            </div>

            <nav aria-label={texts.sections} className="mt-8 border-t border-slate-200 pt-4">
              <ul className="flex flex-wrap gap-x-6">
                {texts.navigation.map(({ target, label }) => (
                  <li key={target}><a href={`#${target}`} className="inline-flex min-h-10 items-center text-sm font-semibold text-slate-700 underline-offset-4 hover:text-blue-700 hover:underline">{label}</a>{" "}</li>
                ))}
              </ul>
            </nav>
          </div>
        </header>

        <div className="mx-auto max-w-4xl space-y-16 px-4 py-12 sm:space-y-20 sm:px-6 sm:py-16 lg:px-8">
          <Section id="impact" headingId="impact-heading" icon={Zap} title={texts.impactTitle}>
            <dl className="grid gap-4 sm:grid-cols-2">
              {impact.map(({ value, label, detail, url }) => (
                <div key={label} className={`${CARD} flex flex-col`}>
                  <dt className="order-2 font-semibold text-gray-900">{label}</dt>
                  <dd className="order-1 text-3xl font-bold text-blue-700">{value}</dd>
                  <dd className="order-3 mt-2 text-sm leading-relaxed text-gray-700">{detail} <a className={LINK} href={url}>{texts.source}</a></dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section id="about" headingId="about-heading" icon={Compass} title={texts.aboutTitle}>
            <p className="text-lg leading-relaxed text-gray-700">{person.summary[locale]}</p>
            <ol className="mt-6 grid gap-4 md:grid-cols-3">
              {person.principles.map(({ title, text }) => (
                <li key={title.en} className={CARD}>
                  <h3 className="font-bold text-gray-900">{title[locale]}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-gray-700">{text[locale]}</p>
                </li>
              ))}
            </ol>
          </Section>

          <Section id="case_studies" headingId="case-studies-heading" icon={ClipboardCheck} title={texts.caseStudiesTitle}>
            <div className="space-y-6">
              <div className="grid gap-6 md:grid-cols-2">
                {CV_2026.enterpriseWork.map(({ id, title, company, text }) => (
                  <article key={id} id={id} className={CARD}>
                    <h3 className="text-xl font-bold text-gray-900">{title[locale]}</h3>
                    <p className="mt-1 font-medium text-blue-700">{company}</p>
                    <p className="mt-3 leading-relaxed text-gray-700">{text[locale]}</p>
                  </article>
                ))}
              </div>
              {caseStudies.map((study) => <CaseStudy key={study.id} study={study} locale={locale} />)}
            </div>
          </Section>

          <Section id="experience" headingId="experience-heading" icon={FileText} title={texts.experienceTitle}>
            <div className="space-y-8 border-l-2 border-blue-200 pl-6">
              {CV_2026.experience.map((entry) => (
                <article key={entry.period}>
                  <h3 className="text-xl font-bold text-gray-900">{entry.title[locale]}</h3>
                  <p className="font-medium text-blue-700">{entry.company} · {localizePeriod(entry.period, locale)}</p>
                  {"context" in entry && entry.context ? <p className="text-sm text-gray-600 italic">{entry.context[locale]}</p> : null}
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-gray-700">{entry.bullets.map((bullet) => <li key={bullet.en}>{bullet[locale]}</li>)}</ul>
                </article>
              ))}
            </div>
          </Section>

          <Section id="open_source" headingId="oss-heading" icon={Code2} title={texts.openSourceTitle}>
            <p className="mb-6 text-lg leading-relaxed text-gray-700">{texts.openSource(counted)}</p>
            <ul className="grid gap-4 sm:grid-cols-2">
              {CV_2026.libraries.map((library) => (
                <li key={library.name} data-project={library.name} className={CARD}>
                  <h3 className="text-lg font-bold"><a className={LINK} href={repository(library.name)}>{library.name}</a></h3>{" "}
                  <p className="mt-2 text-sm leading-relaxed text-gray-700">{library.description[locale]}</p>
                  <p className="mt-2 text-sm text-gray-700">
                    <a className={LINK} href={packageUrl(library.name)}>{formatCount(library.installs, locale)} {texts.installs}</a>, {texts.since} {library.since}
                  </p>
                </li>
              ))}
            </ul>
            <h3 className="mt-10 mb-4 text-xl font-bold">{texts.projectsTitle}</h3>
            <ul className="grid gap-4 md:grid-cols-3">
              {CV_2026.projects.map(({ label, description, repositories }) => (
                <li key={label.en} data-project={label[locale]} className={CARD}>
                  <h4 className="font-semibold text-gray-900">{label[locale]}</h4>
                  <p className="mt-2 text-sm leading-relaxed text-gray-700">{description[locale]}</p>
                  <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    {repositories.map((name) => <li key={name}><a className={LINK} href={repository(name)}>{name}</a></li>)}
                  </ul>
                </li>
              ))}
            </ul>
          </Section>

          <Section id="skills" headingId="skills-heading" icon={Wrench} title={texts.skillsTitle}>
            <dl className={`${CARD} space-y-4`}>
              {[
                ...CV_2026.technologyGroups.map(({ label, technologies }) => [label[locale], technologies] as const),
                [CV_2026.collaboration.label[locale], CV_2026.collaboration.topics] as const,
              ].map(([label, topics]) => (
                <div key={label} data-skills={label} className="sm:grid sm:grid-cols-[13rem_1fr] sm:gap-4">
                  <dt className="font-semibold text-gray-900">{label}</dt>
                  <dd className="text-gray-700">{topics.join(", ")}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section id="publications" headingId="publications-heading" icon={FlaskConical} title={texts.publicationsTitle}>
            <ul className="grid gap-4 sm:grid-cols-2">
              <li className={CARD}>
                <h3 className="font-semibold"><a className={LINK} href={`${repository("agent-loop")}/tree/main/docs/dogfood`}>{texts.experimentsTitle}</a></h3>
                <p className="mt-2 text-sm leading-relaxed text-gray-700">{texts.experiments}</p>
              </li>
              <li id="cv-check" className={CARD}>
                <h3 id="cv-check-heading" className="font-semibold"><a className={LINK} href={new URL(PAGES.check[locale].url).pathname}>{texts.checkTitle}</a></h3>
                <p className="mt-2 text-sm leading-relaxed text-gray-700">{texts.check}</p>
              </li>
              {texts.talks.map(({ title, event }) => (
                <li key={title} className={CARD}>
                  <h3 className="font-semibold text-gray-900">{title}</h3>
                  <p className="mt-2 text-sm text-gray-700">{event}</p>
                </li>
              ))}
            </ul>
          </Section>

          <Section id="education" headingId="education-heading" icon={GraduationCap} title={texts.educationTitle}>
            <div className="grid gap-4 md:grid-cols-2">
              <article className={CARD}>
                <h3 className="text-lg font-bold text-gray-900">{texts.qualificationsTitle}</h3>
                <dl className="mt-3 space-y-3">
                  {CV_2026.education.map(({ period, qualification }) => (
                    <div key={period}>
                      <dt className="text-sm font-semibold text-blue-700">{period}</dt>
                      <dd className="text-sm text-gray-700">{qualification[locale]}</dd>
                    </div>
                  ))}
                </dl>
              </article>
              <article className={CARD}>
                <h3 className="text-lg font-bold text-gray-900">{texts.personalTitle}</h3>
                <dl className="mt-3 space-y-3 text-sm text-gray-700">
                  {personal.map(([name, value]) => <div key={name}><dt className="inline font-semibold">{name}:</dt> <dd className="inline">{value}</dd></div>)}
                </dl>
              </article>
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
