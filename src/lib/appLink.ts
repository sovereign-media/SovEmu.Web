// The Android app's deep links: this page's URL with `sovemu` for its scheme
// (`sovemu://<server>/<path>?<query>`). A self-hosted server cannot have verified https App
// Links, so the app takes its own scheme, and matches the link's server to its signed-in
// accounts (SovEmu.Android's `DeepLink.kt`). Only the screens the app has open in it.

/** The screens the app opens from a link: a game's panel (`?game=`, `?details=`), a system, Search. */
const APP_SCREENS = ["/", "/system/", "/search/"];

/** The app's link for the page at `href`, or null on a screen the app has no link for. */
export function appLink(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (!APP_SCREENS.includes(url.pathname)) return null;
  return `sovemu://${url.host}${url.pathname}${url.search}`;
}

/** Whether the browser is on Android, where the app may be installed to take the link. */
export function onAndroid(userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
  return /\bAndroid\b/.test(userAgent);
}
