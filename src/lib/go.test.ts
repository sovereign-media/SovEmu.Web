import { describe, expect, it, vi } from "vitest";
import { goBack, pathOf, screenKey, setNavigator } from "./go";

describe("goBack", () => {
  it("goes back only to an entry of the app's own, else to the fallback in place", () => {
    // Quitting a game opened from a bookmark must not leave the app for the page before it.
    const back = vi.fn();
    vi.stubGlobal("history", { back });
    const navigate = vi.fn();
    setNavigator(navigate);
    goBack("/system/?id=nes", { __TSR_index: 3 });
    expect(back).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
    goBack("/system/?id=nes", { __TSR_index: 0 });
    goBack("/system/?id=nes", null);
    expect(navigate.mock.calls).toEqual([
      ["/system/?id=nes", true],
      ["/system/?id=nes", true],
    ]);
    expect(back).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});

describe("screen keys", () => {
  it("a screen's own parameters do not make it a new screen", () => {
    expect(screenKey("/system/?id=snes&game=7", ["game"])).toBe(screenKey("/system/?id=snes", ["game"]));
    expect(screenKey("/system/?id=snes", ["game"])).not.toBe(screenKey("/system/?id=nes", ["game"]));
    expect(screenKey("/play/?game=1&start=0")).not.toBe(screenKey("/play/?game=2&start=0"));
  });

  it("names a URL's screen by its path, trailing slash and all", () => {
    expect(pathOf("/system/?id=snes&game=7")).toBe("/system/");
    expect(pathOf("/play?game=1")).toBe("/play/");
    expect(pathOf("/")).toBe("/");
  });
});
