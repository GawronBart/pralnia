import type { Metadata } from "next";
import { Suspense } from "react";
import { LanguageSwitch } from "@/components/language-switch";
import { createClient } from "@/lib/supabase/server";
import { selectAll } from "@/lib/select-all";
import { getDictionary, getLocale } from "@/i18n/server";
import { compareRoomCodes } from "@shared/rooms";
import { JoinRoomForm } from "./join-room-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).join.title, robots: { index: false } };
}

export default function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={<div className="min-h-64" />}>
      <Join params={params} />
    </Suspense>
  );
}

async function Join({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [locale, t] = await Promise.all([getLocale(), getDictionary()]);
  const supabase = await createClient();
  // The rooms come only with a working link; the same nothing for a wrong,
  // expired, used up or turned off one.
  const { data } = await selectAll((from, to) =>
    supabase.rpc("room_choices", { token }).order("code").range(from, to),
  );
  const rooms = (data ?? []).sort((a, b) => compareRoomCodes(a.code, b.code));

  return (
    <div className="space-y-6" lang={locale}>
      <div className="flex items-start justify-between gap-3">
        <h1 className="page-title">{rooms.length ? t.join.heading : t.join.title}</h1>
        <LanguageSwitch
          current={locale}
          next={`/dolacz/${encodeURIComponent(token)}`}
          label={t.languageSwitch.label}
        />
      </div>
      {rooms.length ? (
        <>
          <p>{t.join.lead}</p>
          <JoinRoomForm token={token} locale={locale} rooms={rooms} t={t.join} pickerT={t.roomPicker} />
        </>
      ) : (
        <p className="notice" role="alert" data-testid="invite-invalid">
          {t.join.invalid}
        </p>
      )}
    </div>
  );
}
