import type { MouseEvent } from "react";
import { PAGES } from "../../seo/pages";
import type { InjectionPerspective } from "./InjectionPerspectivePanel";
import { useCvCopy, useCvLocale, type SupportedLocale } from "./copy";
import type { ViewMode } from "./types";

interface ViewControlsProps {
  viewMode: ViewMode;
  injectionPerspective: InjectionPerspective;
  showGamification: boolean;
  onSwitchView: (mode: ViewMode) => void;
  onTogglePerspective: () => void;
  onToggleGamification: () => void;
}

export function ViewControls({
  viewMode,
  injectionPerspective,
  showGamification,
  onSwitchView,
  onTogglePerspective,
  onToggleGamification,
}: ViewControlsProps) {
  const copy = useCvCopy();
  const { locale, setLocale } = useCvLocale();

  // Real links, so both languages can be found and shared. A plain click switches in place and keeps view and XP.
  const localeLink = (target: SupportedLocale, label: string) => (
    <a
      href={new URL(PAGES[target].url).pathname}
      hrefLang={target}
      lang={target}
      aria-current={locale === target ? "page" : undefined}
      onClick={(event: MouseEvent) => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        setLocale(target);
        document.documentElement.lang = target;
        document.title = PAGES[target].title;
        window.history.replaceState(null, "", new URL(PAGES[target].url).pathname + window.location.hash);
      }}
      className={`view-switch-btn ${locale === target ? "active" : ""}`}
    >
      {label}
    </a>
  );
  const isDemo = viewMode === "prompt_injection_cv";
  const isAttackerPerspective = injectionPerspective === "attacker";

  return (
    <div
      className="view-controls"
      data-view-mode={viewMode}
      data-gamification={isDemo && showGamification ? "true" : undefined}
    >
      <div className="view-controls-inner">
        <div className="view-controls-group" aria-label={copy.viewControls.viewModeAria}>
          <button
            type="button"
            onClick={() => onSwitchView("standard_cv")}
            className={`view-switch-btn ${viewMode === "standard_cv" ? "active" : ""}`}
            aria-pressed={viewMode === "standard_cv"}
          >
            <span className="sm:hidden">{copy.viewControls.cvShort}</span>
            <span className="hidden sm:inline">{copy.viewControls.cvLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => onSwitchView("prompt_injection_cv")}
            className={`view-switch-btn ${isDemo ? "active" : ""}`}
            aria-pressed={isDemo}
          >
            <span className="sm:hidden">{copy.viewControls.intelShort}</span>
            <span className="hidden sm:inline">{copy.viewControls.intelLabel}</span>
          </button>
        </div>

        {isDemo ? (
          <div className="view-controls-group" aria-label={copy.viewControls.intelOptionsAria}>
            <button
              type="button"
              onClick={onTogglePerspective}
              className="view-switch-btn"
              aria-pressed={!isAttackerPerspective}
            >
              <span className="sm:hidden">
                {isAttackerPerspective ? copy.viewControls.attackShort : copy.viewControls.defenseShort}
              </span>
              <span className="hidden sm:inline">
                {isAttackerPerspective
                  ? copy.viewControls.perspectiveAttacker
                  : copy.viewControls.perspectiveDefender}
              </span>
            </button>
            <button
              type="button"
              onClick={onToggleGamification}
              className={`view-switch-btn ${showGamification ? "active" : ""}`}
              aria-pressed={showGamification}
            >
              <span className="sm:hidden">
                {showGamification ? copy.viewControls.xpOnShort : copy.viewControls.xpOffShort}
              </span>
              <span className="hidden sm:inline">
                {showGamification ? copy.viewControls.xpOn : copy.viewControls.xpOff}
              </span>
            </button>
          </div>
        ) : null}

        <div className="view-controls-group" aria-label={copy.viewControls.localeSwitchAria}>
          {localeLink("de", copy.viewControls.localeDe)}
          {localeLink("en", copy.viewControls.localeEn)}
        </div>
      </div>
    </div>
  );
}
