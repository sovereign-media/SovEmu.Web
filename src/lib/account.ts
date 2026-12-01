// The Account screen's words: dates, sizes, the server's uptime, builds and this browser's name.
// No React, so Vitest can check them.

import { formatBytes } from "./numbers";

/** What a fact shows while it loads, when its read failed, and when it has no value. */
export const LOADING = "…";
export const UNAVAILABLE = "Unavailable";
export const EMPTY = "—";

/** A read's state, as TanStack Query names it. */
export type ReadStatus = "pending" | "error" | "success";

/** A fact's value: "…" while loading, "Unavailable" if the read failed, "—" when it is empty. */
export function factText(status: ReadStatus, value: string | null | undefined): string {
  if (status === "pending") return LOADING;
  if (status === "error") return UNAVAILABLE;
  return value || EMPTY;
}

/** "0.1.0 (abc1234)": a version and its commit cut to 7 characters, or the version alone. */
export function withCommit(version: string, commit: string | null | undefined): string {
  const sha = (commit ?? "").trim().slice(0, 7);
  return sha ? `${version} (${sha})` : version;
}

/** An SQLite UTC timestamp ("2026-12-01 16:51:40") as a local date ("1 Dec 2026"); null if unreadable. */
export function localDate(sqliteUtc: string | null | undefined): string | null {
  if (!sqliteUtc) return null;
  const date = new Date(`${sqliteUtc.trim().replace(" ", "T")}Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** "12 files · 3.4 MB", "1 file · 512 B", or "None" for no files. */
export function savesText(files: number, bytes: number): string {
  if (files <= 0) return "None";
  return `${files} ${files === 1 ? "file" : "files"} · ${formatBytes(bytes)}`;
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/**
 * How long the server has run, in its two largest units: "3 days, 4 hours", "5 hours, 12 minutes",
 * "2 minutes"; a zero second unit is left out ("3 days"), and under a minute is "under a minute".
 */
export function uptimeText(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 60) return "under a minute";
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const pair = (a: string, b: number, unit: string) => (b ? `${a}, ${plural(b, unit)}` : a);
  if (days) return pair(plural(days, "day"), hours, "hour");
  if (hours) return pair(plural(hours, "hour"), minutes, "minute");
  return plural(minutes, "minute");
}

/** The server's uptime from when it started (Unix seconds). */
export function uptimeSince(startedAt: number, now = Date.now()): string {
  return uptimeText(now / 1000 - startedAt);
}

/** "Admin" or "Viewer", the role pill's word. */
export function roleLabel(role: string): string {
  return role === "ADMIN" ? "Admin" : "Viewer";
}

/**
 * This browser, short: "Chrome on macOS", "Safari on iOS", "Firefox on Windows". Only the user
 * agent is read (no browser tells a page the machine's name). `touchPoints` tells an iPad, which
 * says it is a Mac, from a Mac.
 */
export function deviceName(ua: string, touchPoints = 0): string {
  return `${browserName(ua)} on ${osName(ua, touchPoints)}`;
}

function browserName(ua: string): string {
  // The order matters: Edge and Opera also say Chrome, Chrome also says Safari.
  if (/Edg(e|A|iOS)?\//.test(ua)) return "Edge";
  if (/OPR\/|Opera/.test(ua)) return "Opera";
  if (/SamsungBrowser\//.test(ua)) return "Samsung Internet";
  if (/Firefox\/|FxiOS\//.test(ua)) return "Firefox";
  if (/Chrome\/|CriOS\/|Chromium\//.test(ua)) return "Chrome";
  if (/Safari\//.test(ua)) return "Safari";
  return "Browser";
}

function osName(ua: string, touchPoints: number): string {
  // An iPhone also says "like Mac OS X", and an iPad has said Macintosh since iPadOS 13.
  if (/iPhone|iPod/.test(ua)) return "iOS";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return "iPadOS";
  if (/Android/.test(ua)) return "Android";
  if (/Windows/.test(ua)) return "Windows";
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Mac OS X|Macintosh/.test(ua)) return "macOS";
  if (/Linux/.test(ua)) return "Linux";
  return "an unknown system";
}
