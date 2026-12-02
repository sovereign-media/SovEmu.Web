import { describe, expect, it } from "vitest";
import type { InformationFailure, InformationSource, SystemInformation } from "./api";
import {
  failureTries,
  failureWhat,
  informationCell,
  mediaCell,
  mediaHeading,
  sourceAccountText,
  sourceLimitsText,
  sourceQuotaPercent,
  sourceStateText,
} from "./information";

const ss: InformationSource = {
  id: "screenscraper",
  name: "ScreenScraper",
  user: "someone",
  hasAccounts: true,
  state: "READY",
  pausedUntil: null,
  stateReason: null,
  threads: 6,
  requestsPerMinute: 120,
  requestsToday: 1500,
  maxRequestsPerDay: 20000,
  details: [{ key: "level", label: "Level", value: "1" }],
};

describe("a source", () => {
  it("says who it signs in as, so a missing account is plain to see", () => {
    expect(sourceAccountText(ss)).toBe("Signed in as someone");
    expect(sourceAccountText({ ...ss, user: null })).toBe("Guest: no user account is set");
    expect(sourceAccountText({ ...ss, hasAccounts: false, user: null })).toBe("No account needed");
  });

  it("says whether it is asked now, and why not", () => {
    expect(sourceStateText(ss)).toBe("Ready");
    const paused = { ...ss, state: "PAUSED" as const, pausedUntil: null, stateReason: "The daily quota is used up" };
    expect(sourceStateText(paused)).toBe("Paused: The daily quota is used up");
    expect(sourceStateText({ ...paused, pausedUntil: 1_700_000_000 })).toMatch(/^Paused until .+: The daily/);
    expect(sourceStateText({ ...ss, state: "STOPPED", stateReason: "Login error" })).toBe("Stopped: Login error");
  });

  it("gives its limits and today's use", () => {
    expect(sourceLimitsText(ss)).toBe("6 requests at once · 120 a minute · 1,500 of 20,000 today · level 1");
    expect(sourceLimitsText({ ...ss, threads: 1, requestsPerMinute: null, requestsToday: null, details: [] })).toBe(
      "1 request at once",
    );
    expect(sourceQuotaPercent(ss)).toBe(7.5);
    expect(sourceQuotaPercent({ ...ss, maxRequestsPerDay: null })).toBeNull();
  });
});

const nes: SystemInformation = {
  system: "nes",
  name: "Nintendo Entertainment System",
  games: 400,
  found: 380,
  notFound: 15,
  neverLookedUp: 5,
  waiting: 0,
  lookupsFailed: 2,
  errors: 5,
  media: [
    { kind: "BOX_ART", downloaded: 380, queued: 0, failing: 0, gaveUp: 0, none: 0, notAsked: 20 },
    { kind: "SCREENSHOT", downloaded: 0, queued: 0, failing: 0, gaveUp: 0, none: 0, notAsked: 400 },
    { kind: "MARQUEE", downloaded: 0, queued: 0, failing: 0, gaveUp: 0, none: 0, notAsked: 400 },
    { kind: "VIDEO", downloaded: 300, queued: 10, failing: 1, gaveUp: 2, none: 70, notAsked: 17 },
  ],
};

describe("a system's counts", () => {
  it("shows what it has of its games, and the rest in words", () => {
    expect(mediaCell(nes.games, nes.media[3])).toEqual({
      text: "300 / 400",
      detail:
        "300 downloaded · 10 waiting to download · 1 failing · 2 given up · 70 none at the source · 17 not looked up",
      failed: 3,
    });
    expect(mediaCell(nes.games, nes.media[1]).detail).toBe("400 not looked up");
    expect(informationCell(nes)).toEqual({
      text: "380 / 400",
      detail: "380 found · 15 not found · 5 never looked up · 2 lookups failed",
    });
    expect(mediaHeading("MARQUEE")).toBe("Logos");
  });
});

describe("a failure", () => {
  const download: InformationFailure = {
    gameId: 1,
    system: "nes",
    title: "Castlevania",
    step: "DOWNLOAD",
    kind: "VIDEO",
    source: "screenscraper",
    reason: "not an MP4 video",
    attempts: 3,
    gaveUp: true,
    at: 1_700_000_000,
  };

  it("says what failed and where it stands", () => {
    expect(failureWhat(download)).toBe("Video download");
    expect(failureWhat({ ...download, kind: "BOX_ART" })).toBe("Box art download");
    expect(failureTries(download)).toBe("gave up after 3 tries, tried again once a day");
    expect(failureTries({ ...download, gaveUp: false, attempts: 1 })).toBe(
      "1 try so far, tried again by the next downloads",
    );
    const lookup = { ...download, step: "LOOKUP" as const, kind: null };
    expect(failureWhat(lookup, () => "ScreenScraper")).toBe("Lookup at ScreenScraper");
    expect(failureTries(lookup)).toBe("asked again by the next lookup");
  });
});
