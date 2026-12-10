import { describe, expect, it } from "vitest";
import { ago, agoFromSqlite } from "./time";

describe("time ago", () => {
  const now = Date.parse("2026-11-14T12:00:00Z");
  const secondsAgo = (s: number) => now / 1000 - s;

  it("counts in minutes, hours, days, months and years, as the other clients do", () => {
    // The Android and Apple TV apps' formatAgo: the same save reads the same on every screen.
    expect(ago(secondsAgo(20), now)).toBe("just now");
    expect(ago(secondsAgo(60), now)).toBe("1 minute ago");
    expect(ago(secondsAgo(180), now)).toBe("3 minutes ago");
    expect(ago(secondsAgo(3600), now)).toBe("1 hour ago");
    expect(ago(secondsAgo(86_400), now)).toBe("1 day ago");
    expect(ago(secondsAgo(4 * 86_400), now)).toBe("4 days ago");
    expect(ago(secondsAgo(60 * 86_400), now)).toBe("2 months ago");
    expect(ago(secondsAgo(400 * 86_400), now)).toBe("1 year ago");
    // A client clock a little ahead.
    expect(ago(secondsAgo(-30), now)).toBe("just now");
  });

  it("counts a unit down, never up", () => {
    // Rounding made a save 1.6 days old "2 days ago" here and "1 day ago" on the TV beside it.
    expect(ago(secondsAgo(86_400 * 1.6), now)).toBe("1 day ago");
    expect(ago(secondsAgo(3600 * 21.7), now)).toBe("21 hours ago");
  });

  it("counts seconds when asked", () => {
    expect(ago(secondsAgo(2), now, { seconds: true })).toBe("just now");
    expect(ago(secondsAgo(30), now, { seconds: true })).toBe("30 seconds ago");
  });

  it("reads SQLite's timestamps", () => {
    expect(agoFromSqlite(null, now)).toBe("never");
    expect(agoFromSqlite("2026-11-14 11:59:40", now)).toBe("just now");
    expect(agoFromSqlite("2026-11-14 11:30:00", now)).toBe("30 minutes ago");
    expect(agoFromSqlite("2026-11-13 12:00:00", now)).toBe("1 day ago");
    expect(agoFromSqlite("2026-11-10 12:00:00", now)).toBe("4 days ago");
  });
});
