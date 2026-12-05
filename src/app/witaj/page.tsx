import type { Metadata } from "next";
import { Suspense } from "react";
import { LanguageSwitch } from "@/components/language-switch";
import { ReasonNotice } from "@/components/reason-notice";
import { getDictionary, getLocale } from "@/i18n/server";
import { PasteLinkForm } from "./paste-link-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).welcome.title };
}

export default function WelcomePage() {
  return (
    <Suspense fallback={<div className="min-h-64" />}>
      <Welcome />
    </Suspense>
  );
}

/** A phone without the app yet: the way in is the link from the dormitory's group. */
async function Welcome() {
  const [locale, t] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <div className="space-y-6" lang={locale}>
      <div className="flex items-start justify-between gap-3">
        <h1 className="page-title">{t.welcome.heading}</h1>
        <LanguageSwitch current={locale} next="/witaj" label={t.languageSwitch.label} />
      </div>
      <Suspense fallback={null}>
        <ReasonNotice messages={t.welcome.notices} />
      </Suspense>
      <p>{t.welcome.lead}</p>
      <PasteLinkForm t={t.welcome} />
      <p className="muted text-sm">{t.welcome.iosHint}</p>
    </div>
  );
}
