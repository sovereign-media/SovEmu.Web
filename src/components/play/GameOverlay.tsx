// The overlay the loading screen and the in-game menu share, as the Android app's (Player.kt's
// GameOverlay): a scrim over whatever is behind (the loading picture, or the paused game), deeper
// along the top and the bottom where the text sits; the game top left (its title and stars, its
// system and year), where the player is in a chip top right, the stream's status bottom left
// with a corner (the spinner) bottom right, and the content (the start's bar, or the menu's
// panel) centred between.

import { Star } from "lucide-react";
import type { ReactNode } from "react";
import { stars } from "../../lib/esrb";

type GameOverlayProps = {
  title: string;
  /** Out of 1, or null when the game has none. */
  rating: number | null;
  /** The system's full name, and the game's year when known. */
  system: string;
  year: string | null;
  /** `Home network` or `Remote`, once the worker has checked the connection. */
  network: string | null;
  /** `FCEUmm · 256×224 @ 60.10 fps`, once the emulator is up. */
  status: string;
  corner?: ReactNode;
  children?: ReactNode;
};

/** The margin on each axis: at least 24 px, 5% of the screen on a big one (a TV's safe area). */
const MARGIN = "max(24px, 5vw)";
const MARGIN_DOWN = "max(24px, 5vh)";

export function GameOverlay({ title, rating, system, year, network, status, corner, children }: GameOverlayProps) {
  return (
    <div className="absolute inset-0">
      {/* An even scrim, 55%, and about 80% at either edge. */}
      <div aria-hidden className="absolute inset-0 bg-black/55" />
      <div aria-hidden className="absolute inset-x-0 top-0 h-2/5 bg-gradient-to-b from-black/55 to-transparent" />
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/55 to-transparent" />
      <div className="absolute inset-0" style={{ padding: `${MARGIN_DOWN} ${MARGIN}` }}>
        <div className="relative size-full">
          <header className="absolute inset-x-0 top-0 flex items-start gap-6">
            <div className="min-w-0 flex-1">
              {/* The title, then its rating: a long title gives way, not the stars. */}
              <div className="flex min-w-0 items-center gap-4">
                <h1 className="min-w-0 truncate text-[2rem] leading-tight font-black">{title}</h1>
                {rating !== null && (
                  <span className="flex shrink-0 items-center gap-1.5 text-base text-slate-300">
                    <Star className="size-5 text-amber-200" aria-hidden /> {stars(rating)} out of 5
                  </span>
                )}
              </div>
              <p className="truncate text-base text-slate-400">{[system, year].filter(Boolean).join(" · ")}</p>
            </div>
            {network && (
              <span className="shrink-0 rounded-full border border-white/20 bg-black/60 px-4 py-1.5 text-sm font-semibold text-slate-100">
                {network}
              </span>
            )}
          </header>
          <footer className="absolute inset-x-0 bottom-0 flex items-end gap-6">
            <p className="min-w-0 flex-1 text-[13px] text-slate-500 tabular-nums">{status}</p>
            {corner}
          </footer>
          {/* One column as wide as the screen, so a panel wider than a phone shrinks to it. */}
          <div className="absolute inset-0 grid grid-cols-[minmax(0,1fr)] place-items-center">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** A game's year from its release date (`1991-08-23`, or `1991`), or null. */
export const releaseYear = (releaseDate: string | null | undefined): string | null =>
  /^\d{4}/.exec(releaseDate ?? "")?.[0] ?? null;
