import { useMemo } from "react";
import { CV_2026, localizeCv, localizePeriod } from "../../cv2026";
import { useCvLocale } from "./copy";

export interface ExperienceItem {
  readonly title: string;
  readonly companyPeriod: string;
  readonly context?: string;
  readonly bullets?: readonly string[];
}

export const DEFAULT_EXPERIENCE_TIMELINE: readonly ExperienceItem[] = CV_2026.experience.map((entry) => ({
  title: entry.title.de,
  companyPeriod: `${entry.company} · ${entry.period}`,
  context: entry.context?.de,
  bullets: entry.bullets.map((bullet) => bullet.de),
}));

interface ExperienceTimelineProps {
  readonly items?: readonly ExperienceItem[];
}

export function ExperienceTimeline({ items }: ExperienceTimelineProps) {
  const { locale } = useCvLocale();

  const resolvedItems = useMemo<readonly ExperienceItem[]>(() => {
    if (items) {
      return items;
    }

    return CV_2026.experience.map((entry) => ({
      title: localizeCv(entry.title, locale),
      companyPeriod: `${entry.company} · ${localizePeriod(entry.period, locale)}`,
      context: entry.context ? localizeCv(entry.context, locale) : undefined,
      bullets: entry.bullets.map((bullet) => localizeCv(bullet, locale)),
    }));
  }, [items, locale]);

  return (
    <div className="border-l-2 border-blue-200 pl-6 space-y-8">
      {resolvedItems.map((item) => (
        <article key={`${item.title}-${item.companyPeriod}`}>
          <h3 className="text-xl font-bold text-gray-900">
            {item.title}
          </h3>
          <p className="text-blue-600 font-medium">
            {item.companyPeriod}
          </p>
          {item.context ? (
            <p className="mb-2 text-sm italic text-gray-500">
              {item.context}
            </p>
          ) : null}
          {item.bullets?.length ? (
            <ul className="space-y-1 text-gray-600 text-sm list-disc pl-5">
              {item.bullets.map((bullet) => (
                <li key={`${item.companyPeriod}-${bullet}`}>{bullet}</li>
              ))}
            </ul>
          ) : null}
        </article>
      ))}
    </div>
  );
}
