import type { Metadata } from "next";
import { Suspense } from "react";
import { setLocaleAction } from "@/app/actions/locale";
import { safeNextPath } from "@/i18n/config";

// Shown once per device, before login; both languages at the same time.
export const metadata: Metadata = { title: "Język / Language" };

export default function LanguagePage(props: PageProps<"/jezyk">) {
  return (
    <div className="space-y-6">
      <h1 className="page-title">
        <span lang="pl" className="block">Wybierz język</span>
        <span lang="en" className="block">Choose your language</span>
      </h1>
      <Suspense fallback={null}>
        <Choices searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Choices({ searchParams }: { searchParams: PageProps<"/jezyk">["searchParams"] }) {
  const { next } = await searchParams;
  const target = safeNextPath(Array.isArray(next) ? next[0] : next);
  return (
    <div className="grid gap-3">
      {[
        { locale: "pl", name: "Polski" },
        { locale: "en", name: "English" },
      ].map((o) => (
        <form key={o.locale} action={setLocaleAction}>
          <input type="hidden" name="locale" value={o.locale} />
          <input type="hidden" name="next" value={target} />
          <button className="btn-primary w-full py-5 text-xl" lang={o.locale}>
            {o.name}
          </button>
        </form>
      ))}
    </div>
  );
}
