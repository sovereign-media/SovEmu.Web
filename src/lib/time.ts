// How long ago something happened, in words, one way across the app and the same as the Android
// and Apple TV apps' `formatAgo`: saves, recently played, job runs, exports, client errors.

/**
 * "just now", "3 minutes ago", "1 hour ago", "4 days ago", "2 months ago", from Unix seconds,
 * each unit counted down (a day and a half is "1 day ago"), as the other clients count. With
 * `seconds`, under a minute counts in seconds ("30 seconds ago") for what changes that often.
 */
export function ago(unix: number, now = Date.now(), { seconds = false } = {}): string {
  const s = Math.max(0, Math.floor(now / 1000 - unix));
  if (s < (seconds ? 5 : 60)) return "just now";
  if (s < 60) return plural(s, "second");
  if (s < 3600) return plural(Math.floor(s / 60), "minute");
  if (s < 86_400) return plural(Math.floor(s / 3600), "hour");
  if (s < 30 * 86_400) return plural(Math.floor(s / 86_400), "day");
  if (s < 365 * 86_400) return plural(Math.floor(s / (30 * 86_400)), "month");
  return plural(Math.floor(s / (365 * 86_400)), "year");
}

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
}

/** [`ago`] from an SQLite UTC timestamp ("2026-11-13 23:00:00"); "never" for none. */
export function agoFromSqlite(sqliteUtc: string | null, now = Date.now()): string {
  if (!sqliteUtc) return "never";
  return ago(Date.parse(`${sqliteUtc.replace(" ", "T")}Z`) / 1000, now);
}
