import { describe, expect, it } from "vitest";
import { holdScreen } from "./wakeLock";

/** A wake lock that counts what is held, and a page whose visibility the test sets. */
function fakes() {
  const state = { held: 0, requests: 0 };
  const lock = {
    request: async () => {
      state.requests++;
      state.held++;
      return {
        release: async () => {
          state.held--;
        },
      };
    },
  };
  let listener: (() => void) | null = null;
  const page = {
    visibilityState: "visible",
    addEventListener: (_: "visibilitychange", l: () => void) => {
      listener = l;
    },
    removeEventListener: () => {
      listener = null;
    },
  };
  const show = (visible: boolean) => {
    page.visibilityState = visible ? "visible" : "hidden";
    listener?.();
  };
  return { state, lock, page, show, listening: () => listener !== null };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("holdScreen", () => {
  it("holds the screen while a game plays and lets it go after", async () => {
    // Held past the game, the menus would never let the device's own screensaver or sleep
    // start: what Amazon's Fire TV certification fails an app for.
    const { state, lock, page, listening } = fakes();
    const release = holdScreen(lock, page);
    await settle();
    expect(state.held).toBe(1);
    release();
    expect(state.held).toBe(0);
    expect(listening()).toBe(false);
  });

  it("asks again when the page shows after being hidden", async () => {
    // The browser drops the lock on every hide: without asking again, switching tabs once
    // mid-game would let the screen sleep for the rest of it.
    const { state, lock, page, show } = fakes();
    holdScreen(lock, page);
    await settle();
    show(false);
    show(true);
    await settle();
    expect(state.requests).toBe(2);
  });

  it("lets go of a lock granted after the game ended", async () => {
    // A game left before the browser answered would otherwise keep the screen awake in the menus.
    const { state, lock, page } = fakes();
    holdScreen(lock, page)();
    await settle();
    expect(state.held).toBe(0);
  });

  it("asks nothing while the page is hidden, and does nothing without the API", async () => {
    const { state, lock, page, show } = fakes();
    page.visibilityState = "hidden";
    holdScreen(lock, page);
    show(false);
    await settle();
    expect(state.requests).toBe(0);
    expect(() => holdScreen(undefined, page)()).not.toThrow();
  });
});
