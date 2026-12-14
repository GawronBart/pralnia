import { setLocaleAction } from "@/app/actions/locale";

/** The first visit on a device: the language, in both languages at once, then back to `next`. */
export function LanguageHeading() {
  return (
    <h1 className="page-title">
      <span lang="pl" className="block">Wybierz język</span>
      <span lang="en" className="block">Choose your language</span>
    </h1>
  );
}

export function LanguageButtons({ next }: { next: string }) {
  return (
    <div className="grid gap-3">
      {[
        { locale: "pl", name: "Polski" },
        { locale: "en", name: "English" },
      ].map((o) => (
        <form key={o.locale} action={setLocaleAction}>
          <input type="hidden" name="locale" value={o.locale} />
          <input type="hidden" name="next" value={next} />
          <button className="btn-primary w-full py-5 text-xl" lang={o.locale}>
            {o.name}
          </button>
        </form>
      ))}
    </div>
  );
}
