// Notifications on the iPhone and iPad: only in the app opened from the home
// screen, since iOS 16.4; never in a browser tab.

export type Ios = {
  /** Web push exists from iOS 16.4 (an unknown version counts as new). */
  push: boolean;
  /** Opened inside another app (Messenger, Instagram): no "Add to Home Screen" there. */
  inApp: boolean;
};

/** An iPhone or iPad by its browser, or null. Newer iPads say they are a Mac, but have a touch screen. */
export function iosFrom(userAgent: string, maxTouchPoints: number): Ios | null {
  const iphone = /iphone|ipad|ipod/i.test(userAgent);
  const ipadAsMac = /macintosh/i.test(userAgent) && maxTouchPoints > 1;
  if (!iphone && !ipadAsMac) return null;
  const version = (iphone ? /\bOS (\d+)_(\d+)/ : /\bVersion\/(\d+)\.(\d+)/).exec(userAgent);
  const [major, minor] = version ? [Number(version[1]), Number(version[2])] : [Infinity, 0];
  return {
    push: major > 16 || (major === 16 && minor >= 4),
    // Safari and other browsers say "Safari/"; a page inside an app does not (or names the app).
    inApp: /FBA[NV]|Instagram/.test(userAgent) || !/Safari\//.test(userAgent),
  };
}

/** Opened from the icon on the home screen (no browser around it). */
export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * The group link this phone joined with, kept in an iPhone's browser only: the
 * app on the home screen asks for it again (it does not share Safari's cookies).
 */
const LINK_STORAGE_KEY = "pralnia:link-z-grupy";

export function keepInviteLink(token: string) {
  if (!iosFrom(navigator.userAgent, navigator.maxTouchPoints) || isStandalone()) return;
  try {
    localStorage.setItem(LINK_STORAGE_KEY, `${location.origin}/dolacz/${token}`);
  } catch {
    // Private mode or blocked storage: the link is in the group.
  }
}

export function keptInviteLink(): string | null {
  try {
    return localStorage.getItem(LINK_STORAGE_KEY);
  } catch {
    return null;
  }
}
