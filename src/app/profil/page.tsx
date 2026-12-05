import type { Metadata } from "next";
import Link from "next/link";
import { fill } from "@/i18n/fill";
import { Suspense } from "react";
import { getCurrentProfile } from "@/lib/auth";
import { logoutAction } from "@/app/login/actions";
import { NotificationsCard } from "@/components/notifications-card";
import { LanguageSwitch } from "@/components/language-switch";
import { Loading } from "@/components/loading";
import { getDictionary, getLocale } from "@/i18n/server";
import { DeleteAccountForm } from "./delete-account-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).profile.title };
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<Loading />}>
      <Profile />
    </Suspense>
  );
}

async function Profile() {
  const [profile, locale, t] = await Promise.all([getCurrentProfile(), getLocale(), getDictionary()]);

  return (
    <div className="space-y-6">
      <section className="card space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h1 className="page-title">{t.profile.title}</h1>
          <LanguageSwitch current={locale} next="/profil" label={t.languageSwitch.label} />
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {/* A phone from the group link has a number; admins and old PG accounts an email. */}
          {profile.device ? (
            <>
              <dt className="muted">{t.profile.device}</dt>
              <dd data-testid="device-no">{fill(t.profile.deviceNo, { no: String(profile.deviceNo) })}</dd>
            </>
          ) : (
            <>
              <dt className="muted">{t.profile.email}</dt>
              <dd className="break-all">{profile.email}</dd>
            </>
          )}
          {profile.indexNo && (
            <>
              <dt className="muted">{t.profile.index}</dt>
              <dd>{profile.indexNo}</dd>
            </>
          )}
          <dt className="muted">{t.profile.room}</dt>
          <dd>{profile.roomCode ?? t.profile.noRoom}</dd>
        </dl>
        <div className="flex flex-wrap gap-3 pt-1">
          <Link href="/pokoj" className="btn-secondary">
            {t.profile.changeRoom}
          </Link>
          {/* A phone cannot log back in by itself (only with the link), so no "Wyloguj". */}
          {!profile.device && (
            <form action={logoutAction}>
              <button className="btn-secondary">{t.profile.logout}</button>
            </form>
          )}
        </div>
      </section>

      <NotificationsCard t={t.notifications} />

      <section className="card space-y-3 border-danger/40">
        <h2 className="font-semibold text-danger">{t.profile.deleteHeading}</h2>
        <DeleteAccountForm t={t.deleteAccount} />
      </section>
    </div>
  );
}
