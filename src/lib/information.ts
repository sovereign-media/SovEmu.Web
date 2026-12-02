// The Game information page in words: how each source signs in and stands, each system's
// counts, and each failed lookup or download. No React, so Vitest can check them.

import type { InformationFailure, InformationSource, MediaKind, SystemInformation } from "./api";
import { artworkName, detailNumber } from "./lookup";

const n = (x: number) => x.toLocaleString("en-US");

/** The kinds of media, in the order the page shows them. */
export const MEDIA_KINDS: MediaKind[] = ["BOX_ART", "SCREENSHOT", "MARQUEE", "VIDEO"];

/** A kind of media's name for a heading: "Box art", "Screenshots", "Logos", "Videos". */
export function mediaHeading(kind: MediaKind): string {
  const name = artworkName(kind);
  return `${name[0].toUpperCase()}${name.slice(1)}`;
}

/** Who a source signs in as. */
export function sourceAccountText(s: InformationSource): string {
  if (!s.hasAccounts) return "No account needed";
  return s.user ? `Signed in as ${s.user}` : "Guest: no user account is set";
}

/** Whether a source is asked now, and if not, until when and why. */
export function sourceStateText(s: InformationSource, locale?: string): string {
  switch (s.state) {
    case "READY":
      return "Ready";
    case "PAUSED": {
      const until =
        s.pausedUntil === null
          ? ""
          : ` until ${new Date(s.pausedUntil * 1000).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}`;
      return `Paused${until}${s.stateReason ? `: ${s.stateReason}` : ""}`;
    }
    default:
      return `Stopped${s.stateReason ? `: ${s.stateReason}` : ""}`;
  }
}

/** A source's limits and today's use: "6 requests at once · 120 a minute · 1,500 of 20,000 today". */
export function sourceLimitsText(s: InformationSource): string {
  const parts = [`${n(s.threads)} request${s.threads === 1 ? "" : "s"} at once`];
  if (s.requestsPerMinute) parts.push(`${n(s.requestsPerMinute)} a minute`);
  if (s.requestsToday !== null) {
    parts.push(
      s.maxRequestsPerDay ? `${n(s.requestsToday)} of ${n(s.maxRequestsPerDay)} today` : `${n(s.requestsToday)} today`,
    );
  }
  const level = detailNumber(s.details, "level");
  if (level !== null) parts.push(`level ${level}`);
  return parts.join(" · ");
}

/** How far into its daily quota a source is, 0-100, if it says. */
export function sourceQuotaPercent(s: InformationSource): number | null {
  if (s.requestsToday === null || !s.maxRequestsPerDay) return null;
  return Math.min(100, (100 * s.requestsToday) / s.maxRequestsPerDay);
}

type MediaCounts = SystemInformation["media"][number];

/** A system's cell for one kind of media: what it has of its games, and the rest in words. */
export function mediaCell(games: number, c: MediaCounts): { text: string; detail: string; failed: number } {
  const parts = [
    [c.downloaded, "downloaded"],
    [c.queued, "waiting to download"],
    [c.failing, "failing"],
    [c.gaveUp, "given up"],
    [c.none, "none at the source"],
    [c.notAsked, "not looked up"],
  ] as const;
  return {
    text: `${n(c.downloaded)} / ${n(games)}`,
    detail: parts
      .filter(([count]) => count > 0)
      .map(([count, what]) => `${n(count)} ${what}`)
      .join(" · "),
    failed: c.failing + c.gaveUp,
  };
}

/** A system's information cell: the games with information, and the rest in words. */
export function informationCell(s: SystemInformation): { text: string; detail: string } {
  const parts = [
    [s.found, "found"],
    [s.notFound, "not found"],
    [s.neverLookedUp, "never looked up"],
    [s.waiting, "owed a lookup"],
    [s.lookupsFailed, "lookups failed"],
  ] as const;
  return {
    text: `${n(s.found)} / ${n(s.games)}`,
    detail: parts
      .filter(([count]) => count > 0)
      .map(([count, what]) => `${n(count)} ${what}`)
      .join(" · "),
  };
}

/** What failed: "Lookup at ScreenScraper", "Video download". */
export function failureWhat(f: InformationFailure, sourceName: (id: string) => string = (id) => id): string {
  if (f.step === "LOOKUP") return f.source ? `Lookup at ${sourceName(f.source)}` : "Lookup";
  return f.kind ? `${mediaHeading(f.kind).replace(/s$/, "")} download` : "Download";
}

/** How a failed download stands: "gave up after 3 tries, tried once a day", "1 try so far". */
export function failureTries(f: InformationFailure): string {
  if (f.step === "LOOKUP") return "asked again by the next lookup";
  if (f.gaveUp) return `gave up after ${f.attempts} tries, tried again once a day`;
  return `${f.attempts} ${f.attempts === 1 ? "try" : "tries"} so far, tried again by the next downloads`;
}
