import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPref, setPref } from "./prefs";

describe("prefs", () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
    });
  });

  it("defaults to music on", () => {
    expect(getPref("music")).toBe(true);
  });

  it("keeps a choice", () => {
    setPref("music", false);
    expect(getPref("music")).toBe(false);
  });
});
