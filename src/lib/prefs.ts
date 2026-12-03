// This browser's own choices about the menus, as the Android app keeps them on the device: menu
// music (on by default). Kept in localStorage, so every tab shares them, and read by components
// with `usePref`.
import { useSyncExternalStore } from "react";

export interface Prefs {
  music: boolean;
}

const DEFAULTS: Prefs = { music: true };
const KEYS: Record<keyof Prefs, string> = { music: "sovemu.music" };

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
