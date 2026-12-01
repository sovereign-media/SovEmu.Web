// This browser's own choices about the menus, as the Android app keeps them on the device: menu
// music (on by default) and how long the screensaver waits (5 minutes; 0 turns it off). Kept in
// localStorage, so every tab shares them, and read by components with `usePref`.
import { useSyncExternalStore } from "react";

/** The screensaver's choices, in minutes without input (0: never), in the order the Account
 *  screen steps through them. */
export const SCREENSAVER_CHOICES = [3, 5, 10, 0] as const;

export interface Prefs {
  music: boolean;
  screensaverMinutes: number;
}

const DEFAULTS: Prefs = { music: true, screensaverMinutes: 5 };
const KEYS: Record<keyof Prefs, string> = { music: "sovemu.music", screensaverMinutes: "sovemu.screensaver" };

const listeners = new Set<() => void>();

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** One choice, or its default when this browser has never made it (or it is unreadable). */
export function getPref<K extends keyof Prefs>(key: K): Prefs[K] {
  const raw = storage()?.getItem(KEYS[key]);
  if (raw == null) return DEFAULTS[key];
  const fallback = DEFAULTS[key];
  if (typeof fallback === "boolean") return (raw === "true") as Prefs[K];
  const n = Number(raw);
  return (Number.isFinite(n) && n >= 0 ? n : fallback) as Prefs[K];
}

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  storage()?.setItem(KEYS[key], String(value));
  for (const l of listeners) l();
}

/** The screensaver choice after `minutes`: 3 → 5 → 10 → off → 3. */
export function nextScreensaver(minutes: number): number {
  const i = SCREENSAVER_CHOICES.indexOf(minutes as (typeof SCREENSAVER_CHOICES)[number]);
  return SCREENSAVER_CHOICES[(i + 1) % SCREENSAVER_CHOICES.length];
}

/** The Account screen's chip for a screensaver choice: "After 5 minutes", or "Off". */
export const screensaverLabel = (minutes: number) => (minutes === 0 ? "Off" : `After ${minutes} minutes`);

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab's change.
  const onStorage = (e: StorageEvent) => {
    if (e.key && Object.values(KEYS).includes(e.key)) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** A choice, kept up to date as it changes (here or in another tab). */
export function usePref<K extends keyof Prefs>(key: K): Prefs[K] {
  return useSyncExternalStore(
    subscribe,
    () => getPref(key),
    () => DEFAULTS[key],
  );
}
