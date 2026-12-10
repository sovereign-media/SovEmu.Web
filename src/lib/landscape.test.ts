import { describe, expect, it, vi } from "vitest";
import { holdLandscape, isPhone, type LandscapeEnv, releaseLandscape } from "./landscape";

const env = (over: Partial<LandscapeEnv> = {}): LandscapeEnv => {
  const doc = { fullscreenElement: null as Element | null, exitFullscreen: vi.fn(async () => {}) };
  return {
    matches: (q) => q === "(any-pointer: coarse)",
    shortSide: 412,
    root: {
      requestFullscreen: vi.fn(async () => {
        doc.fullscreenElement = {} as Element;
      }),
    },
    doc,
    orientation: { lock: vi.fn(async () => {}), unlock: vi.fn() },
    ...over,
  };
};

describe("landscape while playing", () => {
  it("is for phones only", () => {
    // A tablet plays either way up, as the Android app lets it; a laptop's touch screen has a mouse.
    expect(isPhone(env())).toBe(true);
    expect(isPhone(env({ shortSide: 800 }))).toBe(false);
    expect(isPhone(env({ matches: (q) => q.includes("pointer") }))).toBe(false);
  });

  it("goes full screen, then locks, as the browser requires the order", async () => {
    const e = env();
    expect(await holdLandscape(e)).toBe(true);
    expect(e.root.requestFullscreen).toHaveBeenCalled();
    expect(e.orientation?.lock).toHaveBeenCalledWith("landscape");
  });

  it("says no, without throwing, where the browser refuses", async () => {
    // Safari on an iPhone: no lock at all; Chrome without a tap: the lock rejects. The player then
    // asks for the phone to be turned.
    expect(await holdLandscape(env({ orientation: {} }))).toBe(false);
    const refused = env({ orientation: { lock: () => Promise.reject(new Error("NotAllowedError")) } });
    expect(await holdLandscape(refused)).toBe(false);
    expect(await holdLandscape(env({ shortSide: 800 }))).toBe(false);
  });

  it("leaves full screen only when it entered it", async () => {
    // A player already full screen (the browser's own button) stays so after the game.
    const e = env();
    await holdLandscape(e);
    releaseLandscape(e);
    expect(e.orientation?.unlock).toHaveBeenCalled();
    expect(e.doc.exitFullscreen).toHaveBeenCalled();

    const already = env();
    already.doc.fullscreenElement = {} as Element;
    await holdLandscape(already);
    releaseLandscape(already);
    expect(already.doc.exitFullscreen).not.toHaveBeenCalled();
  });
});
