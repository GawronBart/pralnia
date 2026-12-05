import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "@/components/icons";
import { Suspense } from "react";
import { requireRoom } from "@/lib/auth";
import { getDictionary } from "@/i18n/server";
import { HangLaundryForm } from "@/components/drying-forms";
import { Loading } from "@/components/loading";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).hang.title };
}

export default function HangPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Hang />
    </Suspense>
  );
}

async function Hang() {
  const [profile, t] = await Promise.all([requireRoom(), getDictionary()]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{t.hang.title}</h1>
        <p className="muted mt-1 text-sm">{t.hang.room(profile.roomCode)}</p>
      </div>
      <HangLaundryForm t={t.dryingForms} />
      <Link href="/" className="link inline-flex items-center gap-1 text-sm">
        <ArrowLeft />
        {t.common.back}
      </Link>
    </div>
  );
}
