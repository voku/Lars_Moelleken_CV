import { ArrowRight, FileSearch } from "lucide-react";
import { PAGES } from "../../seo/pages";
import { useCvCopy, useCvLocale } from "./copy";

export function CvCheckSection() {
  const copy = useCvCopy();
  const { locale } = useCvLocale();

  return (
    <section id="cv-check" aria-labelledby="cv-check-heading">
      <h2 id="cv-check-heading" className="text-3xl font-bold mb-8 flex items-center gap-3">
        <FileSearch className="w-8 h-8 text-blue-600" />
        {copy.cvCheck.title}
      </h2>
      <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-100">
        <p className="text-lg text-gray-700 leading-relaxed mb-4">{copy.cvCheck.description}</p>
        <p className="text-gray-600 mb-6">{copy.cvCheck.privacy}</p>
        <a
          href={new URL(PAGES.check[locale].url).pathname}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        >
          {copy.cvCheck.action}
          <ArrowRight className="h-4 w-4" />
        </a>
      </div>
    </section>
  );
}
