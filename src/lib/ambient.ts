// What the always-on layer (`components/Ambient.tsx`: menu music, scan lines, the screensaver)
// needs to know from the screen: whether a game's in-game menu is open, so the screensaver may
// show over a paused game (never over one being played), as on Android.
type Listener = () => void;

let gamePaused = false;
const listeners = new Set<Listener>();

export const ambient = {
  get gamePaused() {
    return gamePaused;
  },
  /** The player says its game is paused (in-game menu open) or not; it says false on unmount. */
  setGamePaused(paused: boolean) {
    if (paused === gamePaused) return;
    gamePaused = paused;
    for (const l of listeners) l();
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};
