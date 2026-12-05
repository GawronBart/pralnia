// The app's VAPID public key as the browser needs it, and a check whether a
// push subscription was made with it. A subscription made with another key
// (e.g. before the keys were rotated) is refused by the push service (FCM: 403).

export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/**
 * Whether the subscription's key (PushSubscription.options.applicationServerKey)
 * is the app's current key. A browser that does not report the key gets the
 * benefit of the doubt, so it is not re-subscribed on every visit.
 */
export function isCurrentKey(subscriptionKey: ArrayBuffer | null | undefined, currentKey: Uint8Array): boolean {
  if (!subscriptionKey) return true;
  const bytes = new Uint8Array(subscriptionKey);
  return bytes.length === currentKey.length && bytes.every((b, i) => b === currentKey[i]);
}
