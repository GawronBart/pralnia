"use client";

import { useEffect, useState } from "react";
import {
  deletePushSubscriptionAction,
  savePushSubscriptionAction,
  type PushSubscriptionInput,
} from "@/app/actions/push";
import { isCurrentKey, urlBase64ToUint8Array } from "@/lib/push-key";
import { isNudgeHidden, NUDGE_STORAGE_KEY, nudgeHiddenUntil } from "@/lib/notifications-nudge";
import type { Dictionary } from "@/i18n/dictionaries/pl";

type Status =
  | "checking"
  | "unsupported" // no service worker / push in this browser
  | "insecure" // plain http on a phone: push needs HTTPS
  | "ios-install" // iPhone/iPad: push only after "Add to Home Screen"
  | "denied"
  | "off"
  | "on";

const serverKey = () => urlBase64ToUint8Array(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!);

let pending: Promise<string | null> | null = null;

/**
 * Subscribes with the current key and stores the subscription. An existing
 * subscription made with another key (keys rotated) is dropped first: the push
 * service would refuse every message to it.
 */
function subscribeWithCurrentKey(registration: ServiceWorkerRegistration): Promise<string | null> {
  // One at a time: two cards (or a double effect in dev) must not both re-subscribe.
  pending ??= resubscribe(registration).finally(() => {
    pending = null;
  });
  return pending;
}

async function resubscribe(registration: ServiceWorkerRegistration): Promise<string | null> {
  const existing = await registration.pushManager.getSubscription();
  if (existing && isCurrentKey(existing.options.applicationServerKey, serverKey())) {
    const result = await savePushSubscriptionAction(existing.toJSON() as PushSubscriptionInput);
    return result.error ?? null;
  }
  if (existing) {
    await deletePushSubscriptionAction(existing.endpoint);
    await existing.unsubscribe();
  }
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: serverKey(),
  });
  const result = await savePushSubscriptionAction(subscription.toJSON() as PushSubscriptionInput);
  if (result.error) {
    await subscription.unsubscribe();
    return result.error;
  }
  return null;
}

async function detect(): Promise<Status> {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (!window.isSecureContext) return "insecure";
  if (ios && !standalone) return "ios-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return "unsupported";
  }
  if (Notification.permission === "denied") return "denied";
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!registration || !subscription || Notification.permission !== "granted") return "off";
  // Made with an old key: renew it quietly, so pushes reach this device again.
  if (!isCurrentKey(subscription.options.applicationServerKey, serverKey())) {
    return (await subscribeWithCurrentKey(registration)) === null ? "on" : "off";
  }
  return "on";
}

function readStorage(): string | null {
  try {
    return localStorage.getItem(NUDGE_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Notification settings (Profile), or with `compact` a quiet prompt on other
 * screens. `lead` says why to turn them on (after booking or hanging laundry);
 * `dismissible` adds "Nie teraz", which hides the prompt on this device for a while.
 */
export function NotificationsCard({
  t,
  compact = false,
  lead,
  dismissible = false,
}: {
  t: Dictionary["notifications"];
  compact?: boolean;
  lead?: string;
  dismissible?: boolean;
}) {
  const [status, setStatus] = useState<Status>("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    detect().then(
      (found) => {
        setStatus(found);
        if (dismissible) setHidden(isNudgeHidden(readStorage(), Date.now()));
      },
      () => setStatus("unsupported"),
    );
  }, [dismissible]);

  function dismiss() {
    try {
      localStorage.setItem(NUDGE_STORAGE_KEY, String(nudgeHiddenUntil(status, Date.now())));
    } catch {
      // Private mode or blocked storage: hidden until the page is left.
    }
    setHidden(true);
  }

  async function enable() {
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "denied" : "off");
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const failure = await subscribeWithCurrentKey(registration);
      if (failure) {
        setError(failure);
        setStatus("off");
        return;
      }
      setStatus("on");
    } catch {
      setError(t.enableError);
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await deletePushSubscriptionAction(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setStatus("off");
    } finally {
      setBusy(false);
    }
  }

  // A plain prompt says nothing in a browser without notifications; one that explains why does.
  if (status === "checking" || hidden || (compact && (status === "on" || (status === "unsupported" && !lead)))) {
    return null;
  }

  return (
    // On the home page a quiet strip rather than a card: it must not compete with the laundry.
    <section
      className={compact ? "space-y-2 rounded-[14px] bg-(--notice-bg) px-4 py-3.5" : "card space-y-2"}
      data-testid="notifications-card"
    >
      <h2 className={compact ? "text-sm font-semibold" : "font-semibold"}>{t.heading}</h2>
      {lead && status !== "unsupported" && status !== "denied" && <p className="text-sm">{lead}</p>}
      {status === "on" && (
        <>
          <p className="text-sm">{t.on}</p>
          <button className="btn-small" onClick={disable} disabled={busy}>
            {t.turnOff}
          </button>
        </>
      )}
      {(status === "off" || dismissible) && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {status === "off" && (
            <button className="btn-secondary" onClick={enable} disabled={busy}>
              {busy ? t.turningOn : t.turnOn}
            </button>
          )}
          {dismissible && (
            <button type="button" className="link text-sm" onClick={dismiss} data-testid="notifications-dismiss">
              {t.notNow}
            </button>
          )}
        </div>
      )}
      {status === "denied" && (
        <p className="text-sm">
          {t.denied} {compact && t.deniedHow}
        </p>
      )}
      {status === "ios-install" && (
        <p className="text-sm">
          {t.iosLead} <strong>{t.iosShare}</strong>{t.iosThen} <strong>{t.iosAdd}</strong>. {t.iosTail}
        </p>
      )}
      {status === "insecure" && (
        <p className="text-sm">{t.insecure}</p>
      )}
      {status === "unsupported" && (
        <p className="text-sm">{t.unsupported}</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
