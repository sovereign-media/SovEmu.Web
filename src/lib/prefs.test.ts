import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPref, MUSIC_VOLUME, setPref } from "./prefs";

describe("prefs", () => {
  let items: Map<string, string>;
  beforeEach(() => {
    items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
    });
  });

  it("defaults to music off, at three quarters volume", () => {
    // Only the TV apps play music unasked: a browser is often a work laptop or a phone.
    expect(getPref("music")).toBe(false);
    expect(getPref("musicVolume")).toBe(MUSIC_VOLUME);
    expect(MUSIC_VOLUME).toBe(0.75);
  });

  it("keeps a choice", () => {
    setPref("music", true);
    expect(getPref("music")).toBe(true);
    setPref("musicVolume", 0.3);
    expect(getPref("musicVolume")).toBe(0.3);
  });

  it("keeps a browser's earlier choice of music on", () => {
    // Stored before the default changed: a player who turned music on keeps it.
    items.set("sovemu.music", "true");
    expect(getPref("music")).toBe(true);
  });

  it("reads an unusable volume as the default, and clamps one out of range", () => {
    // Edited by hand, or written by a newer client: never a NaN or a volume the audio element throws on.
    items.set("sovemu.musicVolume", "loud");
    expect(getPref("musicVolume")).toBe(MUSIC_VOLUME);
    items.set("sovemu.musicVolume", "1.5");
    expect(getPref("musicVolume")).toBe(1);
    items.set("sovemu.musicVolume", "-1");
    expect(getPref("musicVolume")).toBe(0);
  });
});
