import { describe, expect, it, vi } from "vitest";
import { TV_WIDTH, trackTvScale, tvScale } from "./tvScale";

describe("tvScale", () => {
  it("is 1 up to the TV's width, and the window's share of it beyond", () => {
    expect(tvScale(375)).toBe(1);
    expect(tvScale(TV_WIDTH)).toBe(1);
    expect(tvScale(1920)).toBe(1.5);
    expect(tvScale(2560)).toBe(2);
  });

  it("follows the window as it is resized, until stopped", () => {
    const props = new Map<string, string>();
    const root = { style: { setProperty: (k: string, v: string) => props.set(k, v) } };
    const listeners: (() => void)[] = [];
    const win = {
      innerWidth: 1920,
      addEventListener: vi.fn((_: string, f: () => void) => listeners.push(f)),
      removeEventListener: vi.fn(),
    };
    const stop = trackTvScale(root as unknown as HTMLElement, win as unknown as Window);
    expect(props.get("--tv-scale")).toBe("1.5");
    win.innerWidth = 3840;
    for (const f of listeners) f();
    expect(props.get("--tv-scale")).toBe("3");
    stop();
    expect(win.removeEventListener).toHaveBeenCalledWith("resize", listeners[0]);
  });
});
