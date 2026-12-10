// A home screen row: a titled, horizontally scrolling strip of game or system cards.
import { ChevronLeft, ChevronRight, Play } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Game, RecentGame, SystemSummary } from "../../lib/api";
import { CARD_HEIGHT, cardArt, cardAspect, nextScroll } from "../../lib/home";
import { scrollMotion } from "../../lib/motion";
import { systemBadge } from "../../lib/systems";
import { agoFromSqlite } from "../../lib/time";
import { cn } from "../ui/cn";
import { SaveShot } from "../ui/SaveShot";

type RowProps = { title: string; icon: ReactNode; children: ReactNode };

export function Row({ title, icon, children }: RowProps) {
  const strip = useRef<HTMLDivElement>(null);
  // Arrows only when the row is wider than the screen; measured on resize.
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const v = strip.current;
    if (!v) return;
    const measure = () => setOverflows(v.scrollWidth > v.clientWidth + 4);
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(v);
    return () => resize.disconnect();
  }, []);
  const scroll = (dir: -1 | 1) => {
    const v = strip.current;
    if (v) v.scrollTo({ left: nextScroll(v.scrollLeft, v.clientWidth, v.scrollWidth, dir), behavior: scrollMotion() });
  };
  const arrow = "cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white";
  return (
    <section aria-label={title} className="tv-scale min-w-0">
      <div className="mb-3 flex items-center justify-between px-8">
        <h2 className="flex items-center gap-2 text-lg font-bold [&_svg]:size-5 [&_svg]:text-slate-400">
          {icon}
          {title}
        </h2>
        {/* For a mouse, which cannot swipe a row; a finger swipes it, as on the Android app. */}
        {overflows && (
          <div className="flex gap-1 touch:hidden">
            <button type="button" aria-label={`Scroll ${title} left`} onClick={() => scroll(-1)} className={arrow}>
              <ChevronLeft className="size-5" />
            </button>
            <button type="button" aria-label={`Scroll ${title} right`} onClick={() => scroll(1)} className={arrow}>
              <ChevronRight className="size-5" />
            </button>
          </div>
        )}
      </div>
      <div ref={strip} data-row-strip className="no-scrollbar overflow-x-auto overscroll-x-contain">
        <div className="flex w-max gap-4 px-8 py-3">{children}</div>
      </div>
    </section>
  );
}

const ring = (focused: boolean) => (focused ? "scale-105 ring-4 ring-white/80" : "hover:scale-[1.03]");

type GameCardProps = {
  game: Game | RecentGame;
  row: number;
  col: number;
  /** Landscape (where the player left off) rather than box-art portrait. */
  wide?: boolean;
  focused: boolean;
  color: string;
  /** The system's short name, drawn on a card with no artwork. */
  short: string;
  /** The system's full name, in the caption ("Super Nintendo · 24 minutes ago"). */
  systemName: string;
  onOpen: () => void;
};

export function GameCard({ game, row, col, wide, focused, color, short, systemName, onOpen }: GameCardProps) {
  // Only the Continue row (wide) shows where the player left off. A card is as tall as its row's
  // others and as wide as its art's shape makes it, so the art fills it; art whose shape is not
  // known yet sits whole in the usual card.
  const art = cardArt(game, wide);
  const shot = art?.kind === "screenshot";
  const aspect = cardAspect(art?.aspect, wide);
  const height = wide ? CARD_HEIGHT.wide : CARD_HEIGHT.portrait;
  return (
    <button
      type="button"
      data-row={row}
      data-col={col}
      onClick={onOpen}
      aria-haspopup="dialog"
      className="group grid shrink-0 cursor-pointer gap-2 text-left outline-none"
      style={{ width: height * aspect }}
    >
      <div
        className={cn(
          "relative grid place-items-center overflow-hidden rounded-xl border border-white/10 shadow-xl transition-all duration-200",
          // The Tab key's focus shows as the pad's does.
          "group-focus-visible:ring-4 group-focus-visible:ring-white/80",
          ring(focused),
        )}
        style={{
          height,
          background: shot ? "black" : `linear-gradient(145deg, ${color}, color-mix(in srgb, ${color} 30%, black))`,
        }}
      >
        {!shot && <span className="text-3xl font-black text-white/80">{short}</span>}
        {/* Where the player left off: the whole frame at the shape the player shows it. */}
        {art && shot && <SaveShot url={art.url} aspect={art.aspect} box={aspect} />}
        {art && !shot && (
          <img
            src={art.url}
            alt=""
            loading="lazy"
            className={cn("absolute inset-0 size-full", art.aspect || wide ? "object-cover" : "object-contain")}
          />
        )}
        {wide && (
          <span className="absolute inset-0 grid place-items-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
            <Play className="size-10 fill-white text-white" />
          </span>
        )}
      </div>
      <div className="min-w-0 px-0.5">
        <p className="truncate text-sm font-semibold">{game.title}</p>
        <p className="truncate text-xs text-slate-400">
          {systemName}
          {game.lastPlayedAt && wide ? ` · ${agoFromSqlite(game.lastPlayedAt)}` : ""}
          {game.release && <span className="font-medium text-amber-200/90"> · {game.release}</span>}
        </p>
      </div>
    </button>
  );
}

type SystemCardProps = {
  system: SystemSummary;
  row: number;
  col: number;
  focused: boolean;
  onOpen: () => void;
};

export function SystemCard({ system: s, row, col, focused, onOpen }: SystemCardProps) {
  const badge = systemBadge(s);
  const photo = s.photoUrl;
  return (
    <button
      type="button"
      data-row={row}
      data-col={col}
      onClick={onOpen}
      className="group grid w-56 shrink-0 cursor-pointer gap-2 text-left outline-none"
    >
      <div
        className={cn(
          "relative h-32 overflow-hidden rounded-2xl border border-white/10 shadow-xl transition-all duration-200",
          "group-focus-visible:ring-4 group-focus-visible:ring-white/80",
          ring(focused),
        )}
        style={{ background: `linear-gradient(135deg, ${s.color}, color-mix(in srgb, ${s.color} 35%, black))` }}
      >
        <span
          className={cn(
            "absolute text-4xl leading-none font-black text-white",
            photo ? "top-1/2 left-3 -translate-y-1/2" : "inset-0 grid place-items-center",
          )}
        >
          {s.short}
        </span>
        {photo && (
          <img
            src={photo}
            alt=""
            decoding="async"
            className="absolute right-2 bottom-2 h-[76%] w-[58%] object-contain object-right-bottom"
          />
        )}
        {badge && (
          <span className="absolute right-3 bottom-2 rounded bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">
            {badge}
          </span>
        )}
      </div>
      <div className="min-w-0 px-0.5">
        <p className="truncate text-sm font-semibold">{s.name}</p>
        <p className="text-xs text-slate-400">
          {s.manufacturer} · {s.year} · {s.gameCount} game{s.gameCount === 1 ? "" : "s"}
        </p>
      </div>
    </button>
  );
}
