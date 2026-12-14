import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LanguageSwitch } from "@/components/language-switch";
import { getDictionary, getLocale } from "@/i18n/server";
import { LoginForm } from "./login-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).login.title };
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-64" />}>
      <Login />
    </Suspense>
  );
}

/**
 * Only for admins, who open this address directly: nothing in the app links here.
 * Residents join with the link from the dormitory's group.
 */
async function Login() {
  const [locale, t] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <div className="space-y-6" lang={locale}>
      <div className="flex items-start justify-between gap-3">
        <h1 className="page-title">{t.login.heading}</h1>
        <LanguageSwitch current={locale} next="/login" label={t.languageSwitch.label} />
      </div>
      <LoginForm t={t.login.form} />
      <p className="muted text-sm">
        <Link href="/witaj" className="link">
          {t.login.residentsHint}
        </Link>
      </p>
    </div>
  );
}
