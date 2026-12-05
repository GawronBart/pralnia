import type { MetadataRoute } from "next";
import { getDictionary, getLocale } from "@/i18n/server";

// Reads the language cookie, so it is rendered per request (the name stays the same).
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const [locale, t] = await Promise.all([getLocale(), getDictionary()]);
  return {
    name: "Pralnia DS3",
    short_name: "Pralnia",
    description: t.app.manifestDescription,
    lang: locale,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f5f2ec",
    theme_color: "#1f4e5f",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
