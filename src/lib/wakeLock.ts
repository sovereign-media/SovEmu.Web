// The screen kept awake while a game is played, and only then: a browser counts no gamepad press
// as activity, so a game played with a pad would dim and sleep under the player. Everywhere else
// (the menus, a paused game) the device's own screensaver and sleep apply, as in the apps.
type Sentinel = { release(): Promise<void> };
type Lock = { request(type: "screen"): Promise<Sentinel> };
type Page = {
  readonly visibilityState: string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
};

/**
 * Holds the screen awake until the returned function is called. A browser lets go of a wake lock
 * whenever the page is hidden (another tab, the window minimised), so it is asked for again each
 * time the page shows. Without the Wake Lock API, or if it is refused, nothing happens.
 */
export function holdScreen(lock: Lock | undefined, page: Page): () => void {
  if (!lock) return () => {};
  let held: Sentinel | null = null;
  let done = false;
  const ask = () => {
    if (done || page.visibilityState !== "visible") return;
    lock.request("screen").then(
      (sentinel) => {
        if (done) void sentinel.release();
        else held = sentinel;
      },
      () => {},
    );
  };
  const shown = () => {
    if (page.visibilityState === "visible") ask();
  };
  page.addEventListener("visibilitychange", shown);
  ask();
  return () => {
    done = true;
    page.removeEventListener("visibilitychange", shown);
    void held?.release();
    held = null;
  };
}
