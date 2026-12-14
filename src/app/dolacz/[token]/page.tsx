import type { Metadata } from "next";
import { Suspense } from "react";
import { LanguageButtons, LanguageHeading } from "@/components/language-choice";
import { LanguageSwitch } from "@/components/language-switch";
import { createClient } from "@/lib/supabase/server";
import { selectAll } from "@/lib/select-all";
import { getDictionary, getLocale, hasChosenLocale } from "@/i18n/server";
import { compareRoomCodes } from "@shared/rooms";
import { JoinRoomForm } from "./join-room-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).join.title, robots: { index: false } };
}

export default function JoinPage(props: PageProps<"/dolacz/[token]">) {
  return (
    <Suspense fallback={<div className="min-h-64" />}>
      <Join {...props} />
    </Suspense>
  );
}

async function Join({ params, searchParams }: PageProps<"/dolacz/[token]">) {
  const { token } = await params;
  // This very address, with what Facebook adds to it.
  const query = new URLSearchParams(
    Object.entries(await searchParams).flatMap(([key, value]) => [value ?? []].flat().map((v) => [key, v])),
  ).toString();
  const here = `/dolacz/${encodeURIComponent(token)}${query && `?${query}`}`;

  // The first visit asks for the language right here, not on /jezyk: the address
  // stays the group link, so reloading, copying or opening it elsewhere works.
  if (!(await hasChosenLocale())) {
    return (
      <div className="space-y-6">
        <LanguageHeading />
        <LanguageButtons next={here} />
      </div>
    );
  }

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
          next={here}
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
