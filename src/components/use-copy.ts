"use client";

import { useEffect, useRef, useState } from "react";
import { copyText } from "@/lib/copy-text";

/** Copies a text and says for two seconds how it went. */
export function useCopy() {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(text: string) {
    const ok = await copyText(text);
    setResult(ok ? "copied" : "failed");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setResult(null), 2000);
  }
  return { result, copy };
}
