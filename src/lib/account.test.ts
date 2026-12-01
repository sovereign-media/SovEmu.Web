import { describe, expect, it } from "vitest";
import {
  deviceName,
  EMPTY,
  factText,
  LOADING,
  localDate,
  roleLabel,
  savesText,
  UNAVAILABLE,
  uptimeSince,
  uptimeText,
  withCommit,
} from "./account";

describe("factText", () => {
  it("tells loading, a failed read and an empty value apart", () => {
    // A blank row would read as "nothing there" while the answer is still on its way, or lost.
    expect(factText("pending", "x")).toBe(LOADING);
    expect(factText("error", "x")).toBe(UNAVAILABLE);
    expect(factText("success", null)).toBe(EMPTY);
    expect(factText("success", "")).toBe(EMPTY);
    expect(factText("success", "3 games")).toBe("3 games");
  });
});

describe("withCommit", () => {
  it("cuts the commit to the 7 characters git shows", () => {
    expect(withCommit("0.1.0", "abc1234def5678")).toBe("0.1.0 (abc1234)");
  });

  it("gives the version alone when no commit is known", () => {
    // A server run from a checkout has no revision; "0.1.0 ()" would look like a bug.
    expect(withCommit("0.1.0", null)).toBe("0.1.0");
    expect(withCommit("0.1.0", "")).toBe("0.1.0");
    expect(withCommit("0.1.0", "   ")).toBe("0.1.0");
  });
});

describe("localDate", () => {
  it("reads the server's UTC timestamp as a date", () => {
    // Midday UTC, so the local date is the same in every timezone the tests run in.
    expect(localDate("2026-12-01 12:00:00")).toBe("1 Dec 2026");
  });

  it("gives null for none, or for a timestamp it cannot read", () => {
    expect(localDate(null)).toBeNull();
    expect(localDate("")).toBeNull();
    expect(localDate("yesterday")).toBeNull();
  });
});

describe("savesText", () => {
  it("counts files and their size", () => {
    expect(savesText(12, 3.4 * 1024 ** 2)).toBe("12 files · 3.4 MB");
    expect(savesText(1, 512)).toBe("1 file · 512 B");
  });

  it("says None for no files, whatever the bytes", () => {
    expect(savesText(0, 0)).toBe("None");
    expect(savesText(0, 100)).toBe("None");
  });
});

describe("uptimeText", () => {
  it("names the two largest units", () => {
    expect(uptimeText(3 * 86_400 + 4 * 3600 + 59)).toBe("3 days, 4 hours");
    expect(uptimeText(5 * 3600 + 12 * 60 + 30)).toBe("5 hours, 12 minutes");
    expect(uptimeText(2 * 60 + 5)).toBe("2 minutes");
  });

  it("leaves out a zero second unit and speaks in the singular for one", () => {
    expect(uptimeText(3 * 86_400 + 30 * 60)).toBe("3 days");
    expect(uptimeText(86_400 + 3600)).toBe("1 day, 1 hour");
    expect(uptimeText(3600 + 60)).toBe("1 hour, 1 minute");
  });

  it("says under a minute for a server just started, or a clock that runs behind it", () => {
    // `startedAt` comes from the server's clock: a browser's a little behind gives a negative age.
    expect(uptimeText(10)).toBe("under a minute");
    expect(uptimeText(-5)).toBe("under a minute");
  });

  it("counts from when the server started", () => {
    const now = Date.UTC(2026, 11, 1, 12);
    expect(uptimeSince(now / 1000 - 7200, now)).toBe("2 hours");
  });
});

describe("roleLabel", () => {
  it("says Admin or Viewer", () => {
    expect(roleLabel("ADMIN")).toBe("Admin");
    expect(roleLabel("VIEWER")).toBe("Viewer");
  });
});

describe("deviceName", () => {
  const UA = {
    chromeMac:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    safariMac:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    firefoxWindows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
    edgeWindows:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
    safariIphone:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    chromeAndroid:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    firefoxLinux: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  };

  it("names the browser and the system", () => {
    expect(deviceName(UA.chromeMac)).toBe("Chrome on macOS");
    expect(deviceName(UA.safariMac)).toBe("Safari on macOS");
    expect(deviceName(UA.firefoxWindows)).toBe("Firefox on Windows");
    expect(deviceName(UA.firefoxLinux)).toBe("Firefox on Linux");
  });

  it("tells Edge from the Chrome it also claims to be", () => {
    expect(deviceName(UA.edgeWindows)).toBe("Edge on Windows");
  });

  it("tells a phone from the desktop system its user agent also names", () => {
    // An iPhone says "like Mac OS X", an Android phone says Linux.
    expect(deviceName(UA.safariIphone)).toBe("Safari on iOS");
    expect(deviceName(UA.chromeAndroid)).toBe("Chrome on Android");
  });

  it("tells an iPad, which says it is a Mac, by its touch points", () => {
    expect(deviceName(UA.safariMac, 5)).toBe("Safari on iPadOS");
    expect(deviceName(UA.safariMac, 0)).toBe("Safari on macOS");
  });

  it("still says something for a user agent it does not know", () => {
    expect(deviceName("")).toBe("Browser on an unknown system");
  });
});
