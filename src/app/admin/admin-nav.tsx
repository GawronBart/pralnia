"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/admin", label: "Przegląd" },
  { href: "/admin/grafik", label: "Grafik" },
  { href: "/admin/zapisy", label: "Zapisy" },
  { href: "/admin/pokoje", label: "Pokoje" },
  { href: "/admin/urzadzenia", label: "Urządzenia" },
  { href: "/admin/zaproszenia", label: "Zaproszenia" },
  { href: "/admin/ustawienia", label: "Ustawienia" },
] as const;

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto rounded-[12px] border border-border bg-surface p-1 text-sm">
      {LINKS.map(({ href, label }) => {
        const active = href === "/admin" ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-[8px] px-3 font-medium transition ${
              active ? "bg-accent text-(--accent-contrast)" : "hover:bg-sunken"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
