// The layer over every screen, as the Android app's shell draws it (`Shell.kt`): menu music (the
// server's tracks, each named in a toast at the bottom left as it starts), CRT scan lines over the
// menus, and the screensaver after a while without input, its videos silent so the music plays on
// over it. None of it shows in a game being played (whose picture and sound are the console's own)
// or in the admin pages; the screensaver, and its music, may show over a paused game (its in-game
// menu open).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { CalendarDays, Music, Users } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ambient } from "../lib/ambient";
import type { Game, SystemSummary } from "../lib/api";
import { q } from "../lib/data";
import { formatPlayers, formatReleaseDate } from "../lib/games";
import { Idle } from "../lib/idle";
import { MenuMusic, nowPlaying, type Track } from "../lib/music";
import { swallowHeldPads } from "../lib/nav";
import { usePref } from "../lib/prefs";
import { CLIP_MS, pickGame, pickSystem, SHOT_MS, SHOT_ZOOM } from "../lib/screensaver";
import { cn } from "./ui/cn";

/** How often the wait for the screensaver is checked. */
const CHECK_MS = 5_000;
/** How long the now-playing toast stays. */
const NOW_PLAYING_MS = 4_000;
/** How often the pads are looked at for input that ends (or puts off) the screensaver. */
const PAD_POLL_MS = 250;

/** Where the ambient layer stays away: signed-out pages and the admin area. */
const isQuietPath = (path: string) =>
  path.startsWith("/admin/") || path === "/login/" || path === "/auth/callback/" || path === "/link/";

export default function Ambient() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const signedIn = !!useQuery(q.viewer()).data?.user;
  const paused = useSyncExternalStore(ambient.subscribe, () => ambient.gamePaused);
  const inGame = path.startsWith("/play/");
  const quiet = !signedIn || isQuietPath(path);
  const idle = useIdle(!quiet && (!inGame || paused));
  const musicOn = usePref("music");
  const showSaver = idle.on && !quiet && (!inGame || paused);

  // The server's tracks: asked for only while music may play.
  const tracks = useQuery({ ...q.menuMusic(), enabled: signedIn && musicOn }).data;
  // In the menus and over the screensaver (whose videos are silent), but not over a running game
  // or once the screensaver has gone dark.
  const musicPlays = musicOn && !quiet && (!inGame || showSaver) && !(showSaver && idle.asleep);
  const playing = useMenuMusic(musicPlays, tracks);
  useWakeLock(showSaver && !idle.asleep);

  return (
    <>
      {showSaver && (idle.asleep ? <div aria-hidden className="fixed inset-0 z-[90] bg-black" /> : <Screensaver />)}
      {!quiet && (!inGame || showSaver) && <Scanlines />}
      {musicPlays && playing && <NowPlaying key={playing.key} track={playing.track} overSaver={showSaver} />}
    </>
  );
}

type IdleState = { on: boolean; asleep: boolean };

/** The screensaver's clock: input of any kind puts it off, and the press that ends it is
 *  swallowed (its release too), so it does nothing else. */
function useIdle(enabled: boolean): IdleState {
  const minutes = usePref("screensaverMinutes");
  const [idle] = useState(() => new Idle());
  const [state, setState] = useState<IdleState>({ on: false, asleep: false });

  useEffect(() => idle.subscribe(() => setState({ on: idle.on, asleep: idle.asleep })), [idle]);

  // Input: keys, presses, the pointer and the pads.
  useEffect(() => {
    const swallowedKeys = new Set<string>();
    const key = (e: KeyboardEvent) => {
      if (idle.input()) {
        swallowedKeys.add(e.code);
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    const keyUp = (e: KeyboardEvent) => {
      if (swallowedKeys.delete(e.code)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    const press = (e: Event) => {
      if (idle.input()) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    const move = () => idle.input();
    addEventListener("keydown", key, { capture: true });
    addEventListener("keyup", keyUp, { capture: true });
    addEventListener("pointerdown", press, { capture: true });
    addEventListener("pointermove", move, { passive: true });
    addEventListener("wheel", move, { passive: true });
    const pads = window.setInterval(() => {
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad) continue;
        if (pad.buttons.some((b) => b.pressed) || pad.axes.some((a) => Math.abs(a) > 0.5)) {
          if (idle.input()) swallowHeldPads();
          return;
        }
      }
    }, PAD_POLL_MS);
    return () => {
      removeEventListener("keydown", key, { capture: true });
      removeEventListener("keyup", keyUp, { capture: true });
      removeEventListener("pointerdown", press, { capture: true });
      removeEventListener("pointermove", move);
      removeEventListener("wheel", move);
      clearInterval(pads);
    };
  }, [idle]);

  // Only while the page is visible: hiding it ends the screensaver and restarts the wait.
  useEffect(() => {
    const visibility = () => (document.hidden ? idle.stopped() : idle.started());
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [idle]);

  // The wait, while the screensaver may show.
  useEffect(() => {
    if (!enabled || minutes === 0) return;
    idle.restart();
    const t = window.setInterval(() => idle.check(minutes), CHECK_MS);
    return () => clearInterval(t);
  }, [idle, enabled, minutes]);

  return state;
}

/** Menu music: the server's `tracks`, playing while `on`. Gives the track that started last, for
 *  the now-playing toast (`key` new for each start, the same track twice included). */
function useMenuMusic(on: boolean, tracks: Track[] | undefined) {
  const [playing, setPlaying] = useState<{ key: number; track: Track } | null>(null);
  const [music] = useState(() => new MenuMusic((track) => setPlaying((p) => ({ key: (p?.key ?? 0) + 1, track }))));
  useEffect(() => () => music.close(), [music]);
  useEffect(() => {
    if (tracks) music.setTracks(tracks);
  }, [music, tracks]);
  useEffect(() => {
    const visible = () => music.play(on && !document.hidden);
    visible();
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [music, on]);
  return playing;
}

/** A small toast at the bottom left naming the track that just started: its title, and its artist
 *  when it has one. Over the screensaver it sits above the game's bar. It goes by itself after
 *  NOW_PLAYING_MS. */
function NowPlaying({ track, overSaver }: { track: Track; overSaver: boolean }) {
  // Fades in on the frame after it mounts, and out after NOW_PLAYING_MS.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true));
    const t = window.setTimeout(() => setShown(false), NOW_PLAYING_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(t);
    };
  }, []);
  const { title, artist } = nowPlaying(track);
  return (
    <div
      role="status"
      aria-label={artist ? `Now playing: ${title} by ${artist}` : `Now playing: ${title}`}
      className={cn(
        "pointer-events-none fixed left-4 z-[95] flex max-w-xs items-center gap-3 rounded-xl border border-white/15 bg-black/95 px-4 py-2.5 shadow-xl transition duration-500",
        overSaver ? "bottom-20" : "bottom-4",
        shown ? "translate-x-0 opacity-100" : "-translate-x-2 opacity-0",
      )}
    >
      <Music aria-hidden className="size-4 shrink-0 text-blue-400" />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-slate-100">{title}</p>
        {artist && <p className="truncate text-xs text-slate-400">{artist}</p>}
      </div>
    </div>
  );
}

/** Keeps the screen awake while `on` (and the page is visible), where the browser can. */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    navigator.wakeLock.request("screen").then(
      (l) => (done ? void l.release() : (lock = l)),
      () => {},
    );
    return () => {
      done = true;
      void lock?.release();
    };
  }, [on]);
}

/** CRT scan lines: one dark row in every three device pixels, as the Android app draws them. */
function Scanlines() {
  const dpr = typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const line = 1 / dpr;
  const period = 3 / dpr;
  return (
    <div
      aria-hidden
      data-scanlines
      className="pointer-events-none fixed inset-0 z-[100]"
      style={{
        backgroundImage: `repeating-linear-gradient(to bottom, rgb(0 0 0 / 0.45) 0px, rgb(0 0 0 / 0.45) ${line}px, transparent ${line}px, transparent ${period}px)`,
      }}
    />
  );
}

/** Random games' video snaps (or screenshots), one after another, with a bar along the bottom
 *  naming each: box art, system, title, release date and players. */
function Screensaver() {
  const client = useQueryClient();
  const systems = useQuery(q.systems()).data ?? [];
  const systemsRef = useRef(systems);
  systemsRef.current = systems;
  const [game, setGame] = useState<Game | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const ended = useRef<() => void>(() => {});

  // One game after another: until its video ends (or fails), at most CLIP_MS; a game with no
  // video shows its screenshot for SHOT_MS.
  useEffect(() => {
    let stopped = false;
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    (async () => {
      while (!stopped) {
        const system = pickSystem(systemsRef.current);
        const games = system
          ? await client.fetchQuery(q.system(system.id)).then(
              (s) => s?.games ?? [],
              () => [],
            )
          : [];
        const next = pickGame(games);
        if (stopped) return;
        if (!next) {
          await sleep(2_000);
          continue;
        }
        setDrawing(false);
        await sleep(400); // the veil closes over the old one first
        if (stopped) return;
        setZoomed(false);
        setGame(next);
        if (!next.video) {
          await sleep(50);
          setZoomed(true);
          await sleep(SHOT_MS);
          continue;
        }
        await Promise.race([sleep(CLIP_MS), new Promise<void>((r) => (ended.current = r))]);
      }
    })();
    return () => {
      stopped = true;
      ended.current();
    };
  }, [client]);

  const system = game ? systems.find((s) => s.id === game.system) : undefined;
  return (
    <div role="presentation" data-screensaver className="fixed inset-0 z-[90] flex flex-col bg-black">
      <div className="relative min-h-0 flex-1">
        {game?.video ? (
          <video
            key={game.id}
            src={game.video}
            autoPlay
            muted
            playsInline
            ref={(v) => {
              // Silent, always: the menu music plays over the screensaver. (React sets `muted`
              // only as an attribute, so the element's own flag is set here too.)
              if (v) v.muted = true;
            }}
            onPlaying={() => setDrawing(true)}
            onEnded={() => ended.current()}
            onError={() => ended.current()}
            className="absolute inset-0 size-full object-contain"
          />
        ) : (
          game?.image && (
            <img
              key={game.id}
              src={game.image}
              alt=""
              onLoad={() => setDrawing(true)}
              className="absolute inset-0 size-full object-contain ease-linear"
              style={{
                transform: `scale(${zoomed ? SHOT_ZOOM : 1})`,
                transition: zoomed ? `transform ${SHOT_MS}ms linear` : "none",
              }}
            />
          )
        )}
        <div
          className={cn(
            "absolute inset-0 bg-black transition-opacity duration-[400ms]",
            drawing ? "opacity-0" : "opacity-100",
          )}
        />
      </div>
      <InfoBar game={game} system={system} />
    </div>
  );
}

type InfoBarProps = { game: Game | null; system: SystemSummary | undefined };

function InfoBar({ game, system }: InfoBarProps) {
  const date = game ? formatReleaseDate(game.releaseDate) : null;
  const players = game ? formatPlayers(game.players) : null;
  return (
    <div className="flex h-16 shrink-0 items-center gap-4 border-t border-white/10 bg-surface px-8">
      {game && (
        <div key={game.id} className="flex min-w-0 flex-1 animate-[fade-in_500ms_ease-out] items-center gap-4">
          {game.thumb && <img src={game.thumb} alt="" className="aspect-[3/4] h-12 shrink-0 rounded object-contain" />}
          <span
            className="shrink-0 rounded-md px-2 py-0.5 text-xs font-black text-white"
            style={{ background: system?.color ?? "var(--color-accent)" }}
          >
            {system?.short ?? game.system.toUpperCase()}
          </span>
          <span className="min-w-0 truncate text-xl font-bold text-white">{game.title}</span>
          {system && <span className="shrink-0 truncate text-sm text-slate-400">{system.name}</span>}
          {date && <Fact icon={<CalendarDays />} text={date} />}
          {players && <Fact icon={<Users />} text={players} />}
        </div>
      )}
      <span className="ml-auto shrink-0 text-xs text-slate-500">Press any button</span>
    </div>
  );
}

type FactProps = { icon: ReactNode; text: string };

function Fact({ icon, text }: FactProps) {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-[15px] text-slate-300 [&_svg]:size-4 [&_svg]:text-slate-400">
      {icon}
      {text}
    </span>
  );
}
