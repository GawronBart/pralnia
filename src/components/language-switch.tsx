import { setLocaleAction } from "@/app/actions/locale";
import type { Locale } from "@/i18n/config";

const OPTIONS: { locale: Locale; short: string; name: string }[] = [
  { locale: "pl", short: "PL", name: "Polski" },
  { locale: "en", short: "EN", name: "English" },
];

/** Small PL / EN switch (login page, profile). */
export function LanguageSwitch({ current, next, label }: { current: Locale; next: string; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 text-sm" data-testid="language-switch">
      {OPTIONS.map((o) => (
        <form key={o.locale} action={setLocaleAction}>
          <input type="hidden" name="locale" value={o.locale} />
          <input type="hidden" name="next" value={next} />
          <button
            className={`btn-small ${o.locale === current ? "border-accent bg-(--notice-bg) font-semibold text-accent" : ""}`}
            aria-pressed={o.locale === current}
            aria-label={o.name}
            lang={o.locale}
          >
            {o.short}
          </button>
        </form>
      ))}
    </div>
  );
}
