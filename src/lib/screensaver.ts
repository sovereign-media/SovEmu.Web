// The screensaver's choice of game, as the Android app makes it (`Store.randomScreensaverGame`):
// a system picked in proportion to its games, so a big library shows more of itself, then one of
// that system's games with a video snap or, failing that, a screenshot.
import type { Game, SystemSummary } from "./api";

/** A system with games, weighted by how many it has; null when there are none. */
export function pickSystem(systems: SystemSummary[], random: () => number = Math.random): SystemSummary | null {
  const withGames = systems.filter((s) => s.gameCount > 0);
  const total = withGames.reduce((n, s) => n + s.gameCount, 0);
  if (!total) return null;
  let pick = Math.floor(random() * total);
  for (const s of withGames) {
    pick -= s.gameCount;
    if (pick < 0) return s;
  }
  return withGames[withGames.length - 1];
}

/** A game that has something to show (a video, or a screenshot); null when none has. */
export function pickGame(games: Game[], random: () => number = Math.random): Game | null {
  const showable = games.filter((g) => g.video || g.image);
  return showable.length ? showable[Math.floor(random() * showable.length)] : null;
}

/** The longest a game's video plays before the next one (snaps are usually shorter). */
export const CLIP_MS = 30_000;
/** How long a game with no video shows its screenshot. */
export const SHOT_MS = 12_000;
/** How far a screenshot creeps in while it is shown. */
export const SHOT_ZOOM = 1.06;
/** The videos' own sound: background, not foreground. */
export const VIDEO_VOLUME = 0.35;
