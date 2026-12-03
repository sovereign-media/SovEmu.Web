import { useEffect } from "react";
import { holdScreen } from "../../lib/wakeLock";

/** Keeps the screen awake while `on`: the player passes "a game is being played, not paused". */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on) return;
    return holdScreen("wakeLock" in navigator ? navigator.wakeLock : undefined, document);
  }, [on]);
}
