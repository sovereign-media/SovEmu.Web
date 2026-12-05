// This browser's own choices about the menus, as the Android app keeps them on the device: menu
// music (off by default: only the TV apps play it unasked) and its volume. Kept in localStorage,
// so every tab shares them, and read by components with `usePref`.
import { useSyncExternalStore } from "react";

export interface Prefs {
  music: boolean;
  /** The music's volume, 0 to 1. */
  musicVolume: number;
}

/** The music's volume until this browser picks one: three quarters. */
export const MUSIC_VOLUME = 0.75;

const DEFAULTS: Prefs = { music: false, musicVolume: MUSIC_VOLUME };
const KEYS: Record<keyof Prefs, string> = { music: "sovemu.music", musicVolume: "sovemu.musicVolume" };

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
  if (typeof DEFAULTS[key] === "number") {
    const n = Number(raw);
    return (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : DEFAULTS[key]) as Prefs[K];
  }
  return (raw === "true") as Prefs[K];
}

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  storage()?.setItem(KEYS[key], String(value));
  for (const l of listeners) l();
}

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
