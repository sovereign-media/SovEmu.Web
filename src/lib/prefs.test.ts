import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPref, nextScreensaver, screensaverLabel, setPref } from "./prefs";

describe("prefs", () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
    });
  });

  it("defaults to music on and the screensaver after 5 minutes", () => {
    expect(getPref("music")).toBe(true);
    expect(getPref("screensaverMinutes")).toBe(5);
  });

  it("keeps a choice", () => {
    setPref("music", false);
    setPref("screensaverMinutes", 0);
    expect(getPref("music")).toBe(false);
    expect(getPref("screensaverMinutes")).toBe(0);
  });

  it("steps the screensaver 3, 5, 10, off", () => {
    expect(nextScreensaver(3)).toBe(5);
    expect(nextScreensaver(5)).toBe(10);
    expect(nextScreensaver(10)).toBe(0);
    expect(nextScreensaver(0)).toBe(3);
    expect(screensaverLabel(0)).toBe("Screensaver: off");
    expect(screensaverLabel(10)).toBe("Screensaver: after 10 min");
  });
});
