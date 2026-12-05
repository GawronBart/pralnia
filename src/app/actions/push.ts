"use server";

import { headers } from "next/headers";
import { getCurrentProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getDictionary } from "@/i18n/server";
import { translateDbMessage } from "@/i18n/db-errors";

export type PushSubscriptionInput = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

/** Stores this browser's push subscription for the logged-in user. */
export async function savePushSubscriptionAction(sub: PushSubscriptionInput): Promise<{ error?: string }> {
  const [, t] = await Promise.all([getCurrentProfile(), getDictionary()]);
  const m = t.push;
  if (typeof sub?.endpoint !== "string" || typeof sub.keys?.p256dh !== "string" || typeof sub.keys?.auth !== "string") {
    return { error: m.invalidSubscription };
  }
  const userAgent = (await headers()).get("user-agent")?.slice(0, 300) ?? undefined;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_push_subscription", {
    endpoint: sub.endpoint,
    p256dh: sub.keys.p256dh,
    auth: sub.keys.auth,
    user_agent: userAgent,
  });
  if (error) {
    return { error: (error.code === "22023" && translateDbMessage(error.message ?? "", t)) || m.enableFailed };
  }
  return {};
}

export async function deletePushSubscriptionAction(endpoint: string): Promise<void> {
  await getCurrentProfile();
  if (typeof endpoint !== "string") return;
  const supabase = await createClient();
  // RLS: only the user's own subscriptions can be deleted.
  await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
}
