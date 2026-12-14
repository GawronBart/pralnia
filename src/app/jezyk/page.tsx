import type { Metadata } from "next";
import { Suspense } from "react";
import { LanguageButtons, LanguageHeading } from "@/components/language-choice";
import { safeNextPath } from "@/i18n/config";

// Shown once per device, before /witaj and /login (the group link asks under its own address).
export const metadata: Metadata = { title: "Język / Language" };

export default function LanguagePage(props: PageProps<"/jezyk">) {
  return (
    <div className="space-y-6">
      <LanguageHeading />
      <Suspense fallback={null}>
        <Choices searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Choices({ searchParams }: { searchParams: PageProps<"/jezyk">["searchParams"] }) {
  const { next } = await searchParams;
  return <LanguageButtons next={safeNextPath(Array.isArray(next) ? next[0] : next)} />;
}
