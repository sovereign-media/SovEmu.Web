// The home screen's hero: featured games, one at a time, over their artwork. Arrows, dots,
// a swipe or the pad's left/right change game, stopping at the first and the last (it never
// wraps round); it moves on by itself every few seconds up to the last game, unless the pointer
// is over it or a panel is open over Home. Details opens the game's panel over Home.
//
// Beside the dock (md and up) the artwork runs under it to the window's edge and fades into the
// page at its foot (a mask, so the server's background shows through), while the copy and the
// controls line up with the page after the dock. Every line over the artwork is outlined.
import { ChevronLeft, ChevronRight, Gamepad2, Info, LayoutGrid } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Game } from "../../lib/api";
import { byline, heroAdvance, heroArt, heroStep } from "../../lib/home";
import { reducedMotion } from "../../lib/motion";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";

const ADVANCE_MS = 9000;

type HeroProps = {
  games: Game[];
  index: number;
  onIndex: (i: number) => void;
  focused: boolean;
  color: (system: string) => string;
  short: (system: string) => string;
  /** A system's full name ("Super Nintendo"), the line under the title. */
  name: (system: string) => string;
  /** Opens the game's details panel over Home. */
  onDetails: (g: Game) => void;
  onBrowse: (g: Game) => void;
  /** A panel is open over Home: the hero stays on its game. */
  paused: boolean;
  /** No games at all: say how to add some. */
  empty: boolean;
};

export function Hero({
  games,
  index,
  onIndex,
  focused,
  color,
  short,
  name,
  onDetails,
  onBrowse,
  paused,
  empty,
}: HeroProps) {
  const [hovered, setHovered] = useState(false);
  // Focus inside (a keyboard on Details, a screen reader on the copy) holds the slide too.
  const [focusWithin, setFocusWithin] = useState(false);
  const touch = useRef<number | null>(null);
  const n = games.length;
  const go = (dir: -1 | 1) => n && onIndex(heroStep(index, dir, n));

  // Auto-advance, up to the last game; any change of slide restarts the clock.
  useEffect(() => {
    const next = heroAdvance(index, n);
    // A player who asked for less motion keeps the slide they are on: the dots and arrows move it.
    if (next === null || hovered || focusWithin || paused || reducedMotion()) return;
    const t = setTimeout(() => onIndex(next), ADVANCE_MS);
    return () => clearTimeout(t);
  }, [index, n, hovered, focusWithin, paused, onIndex]);

  // Beside the dock (md and up) the hero runs under it to the screen's edge, so the dock floats
  // over one picture instead of sitting in a strip of its own; what the hero holds keeps clear.
  const box =
    "relative w-full overflow-hidden aspect-square min-h-80 sm:aspect-[16/9] md:-ml-16 md:w-[calc(100%+4rem)] lg:aspect-[16/6.3]";
  if (!n) {
    return (
      <div className={cn(box, "grid place-items-center bg-[radial-gradient(ellipse_at_top,#1e2a4a,transparent_70%)]")}>
        <div className="grid justify-items-center gap-3 px-8 text-center text-slate-400 md:pl-24">
          <Gamepad2 className="size-12 text-slate-600" />
          {empty ? (
            <p>
              No games yet. Add ROMs to the library (one folder per system: <code>nes/</code>, <code>snes/</code>, …)
              and rescan.
            </p>
          ) : (
            <p>No artwork yet: fetch game information on the Library page to fill this space.</p>
          )}
        </div>
      </div>
    );
  }

  const at = Math.min(index, n - 1);
  const game = games[at];
  const line = byline(game);
  const arrow =
    "absolute top-1/2 hidden size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-black/40 text-white transition-colors hover:bg-black/70 sm:grid";
  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured games"
      className={box}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocusWithin(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocusWithin(false)}
      onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touch.current === null) return;
        const dx = e.changedTouches[0].clientX - touch.current;
        touch.current = null;
        if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
      }}
    >
      {/* The artwork and its shading, faded out at the foot into the page. */}
      <div data-hero-art className="fade-out-bottom absolute inset-0">
        {/* Every slide stays mounted, so changing game cross-fades instead of blanking. */}
        {games.map((g, i) => {
          const art = heroArt(g);
          const boxArtOnly = !g.image;
          const c = color(g.system);
          return (
            <div
              key={g.id}
              aria-hidden={i !== at}
              className={cn("absolute inset-0 transition-opacity duration-700", i === at ? "opacity-100" : "opacity-0")}
              style={{ background: `linear-gradient(135deg, ${c}, color-mix(in srgb, ${c} 25%, black))` }}
            >
              {art && (
                <img
                  src={art}
                  alt=""
                  loading={i === at ? "eager" : "lazy"}
                  className={cn("size-full object-cover", boxArtOnly && "scale-110 opacity-50 blur-2xl")}
                />
              )}
              {art && boxArtOnly && (
                <img
                  src={art}
                  alt=""
                  className="absolute top-1/2 right-[8%] hidden h-[70%] -translate-y-1/2 rounded-lg object-contain shadow-2xl lg:block"
                />
              )}
            </div>
          );
        })}
        <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/35 to-transparent" />
      </div>

      {/* Lined up with the rows below (after the dock), and high enough that they never crowd it. */}
      <div className="absolute bottom-0 left-0 max-w-2xl px-8 pr-12 pb-20 sm:pb-24 md:pl-24 lg:pb-28">
        <h2 className="text-outline-thick line-clamp-2 text-3xl leading-tight font-black text-white sm:text-5xl">
          {game.title}
        </h2>
        <p data-hero-system className="text-outline mt-1 truncate text-lg font-semibold text-white">
          {name(game.system)}
        </p>
        {line && <p className="text-outline mt-2 text-sm text-slate-300">{line}</p>}
        {game.description && (
          <p className="text-outline mt-3 line-clamp-2 text-sm leading-relaxed text-slate-300 sm:line-clamp-3">
            {game.description}
          </p>
        )}
        <div className="mt-5 flex gap-2">
          <Button
            data-hero-details
            size="lg"
            variant="light"
            onClick={() => onDetails(game)}
            className={cn(focused && "ring-4 ring-white/60")}
          >
            <Info /> Details
          </Button>
          <Button size="lg" variant="glass" onClick={() => onBrowse(game)}>
            <LayoutGrid /> More {short(game.system)} games
          </Button>
        </div>
      </div>

      {/* As the Android app's on a tablet: an arrow at either side, halfway down, only where there
          is a game to go to (the left one clear of the dock it runs under), and the dots in the
          bottom-right corner. */}
      {n > 1 && at > 0 && (
        <button
          type="button"
          onClick={() => go(-1)}
          aria-label="Previous game"
          className={cn(arrow, "left-3 md:left-[4.75rem]")}
        >
          <ChevronLeft className="size-6" aria-hidden />
        </button>
      )}
      {n > 1 && at < n - 1 && (
        <button type="button" onClick={() => go(1)} aria-label="Next game" className={cn(arrow, "right-3")}>
          <ChevronRight className="size-6" aria-hidden />
        </button>
      )}
      {n > 1 && (
        <fieldset
          aria-label="Choose a featured game"
          className="absolute right-6 bottom-6 m-0 flex min-w-0 items-center border-0 p-0"
        >
          {games.map((g, i) => (
            <button
              key={g.id}
              type="button"
              aria-label={`Show ${g.title}`}
              aria-current={i === at ? "true" : undefined}
              onClick={() => onIndex(i)}
              className="group flex h-6 cursor-pointer items-center px-[3px]"
            >
              <span
                className={cn(
                  "block h-2 rounded-full transition-all motion-reduce:transition-none",
                  i === at ? "w-5 bg-white" : "w-2 bg-white/40 group-hover:bg-white/70",
                )}
              />
            </button>
          ))}
        </fieldset>
      )}
    </section>
  );
}
