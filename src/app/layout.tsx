import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getDictionary, getLocale } from "@/i18n/server";
import { DocumentLang } from "@/components/document-lang";
import { RefreshOnReturn } from "@/components/refresh-on-return";
import { IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

const plexSans = IBM_Plex_Sans({
  variable: "--font-plex-sans",
  subsets: ["latin", "latin-ext"],
});

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: { default: "Pralnia DS3", template: "%s | Pralnia DS3" },
    description: (await getDictionary()).app.description,
    applicationName: "Pralnia DS3",
    appleWebApp: { capable: true, title: "Pralnia", statusBarStyle: "default" },
    icons: {
      icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f2ec" },
    { media: "(prefers-color-scheme: dark)", color: "#131715" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pl" className={`${plexSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="border-b border-border">
          <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3.5">
            <Link href="/" className="text-base font-semibold tracking-tight">
              Pralnia DS3
            </Link>
          </div>
        </header>
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-6 pb-10">{children}</main>
        {/* Admins log in with a code; residents join with the group link. */}
        <footer className="mx-auto flex w-full max-w-3xl justify-end px-4 pb-5 text-xs">
          <Link href="/login" className="muted hover:underline" data-testid="admin-link">
            Admin
          </Link>
        </footer>
        <RefreshOnReturn />
        <Suspense fallback={null}>
          <Lang />
        </Suspense>
      </body>
    </html>
  );
}

/** The static shell says lang="pl"; this corrects it once the cookie is known. */
async function Lang() {
  return <DocumentLang lang={await getLocale()} />;
}

