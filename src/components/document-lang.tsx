"use client";

import { useEffect } from "react";

/** Sets <html lang> for screen readers and translation prompts. */
export function DocumentLang({ lang }: { lang: string }) {
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return null;
}
