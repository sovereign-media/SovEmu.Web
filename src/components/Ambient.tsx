// The layer over every screen, as the Android app's shell draws it (`Shell.kt`): menu music (the
// server's tracks, each named in a toast at the bottom left as it starts) and CRT scan lines over
// the menus. None of it shows in a game, paused or not (whose picture and sound are the console's
// own), or in the admin pages. There is no screensaver: the device's own screensaver and sleep
// take over.
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { Music } from "lucide-react";
import { useEffect, useState } from "react";
import { q } from "../lib/data";
import { MenuMusic, nowPlaying, type Track } from "../lib/music";
import { usePref } from "../lib/prefs";
import { cn } from "./ui/cn";

/** How long the now-playing toast stays. */
const NOW_PLAYING_MS = 4_000;

/** Where the ambient layer stays away: signed-out pages and the admin area. */
const isQuietPath = (path: string) =>
  path.startsWith("/admin/") || path === "/login/" || path === "/auth/callback/" || path === "/link/";

export default function Ambient() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const signedIn = !!useQuery(q.viewer()).data?.user;
  const inGame = path.startsWith("/play/");
  const menus = signedIn && !isQuietPath(path) && !inGame;
  const musicOn = usePref("music");
  const volume = usePref("musicVolume");

  // The server's tracks: asked for only while music may play.
  const tracks = useQuery({ ...q.menuMusic(), enabled: signedIn && musicOn }).data;
  // In the menus, never over a game.
  const musicPlays = musicOn && menus;
  const playing = useMenuMusic(musicPlays, tracks, volume);

  return (
    <>
      {menus && <Scanlines />}
      {musicPlays && playing && <NowPlaying key={playing.key} track={playing.track} />}
    </>
  );
}

/** Menu music: the server's `tracks`, playing while `on`, at `volume` (0 to 1). Gives the track that started last, for
 *  the now-playing toast (`key` new for each start, the same track twice included). */
function useMenuMusic(on: boolean, tracks: Track[] | undefined, volume: number) {
  const [playing, setPlaying] = useState<{ key: number; track: Track } | null>(null);
  const [music] = useState(() => new MenuMusic((track) => setPlaying((p) => ({ key: (p?.key ?? 0) + 1, track }))));
  useEffect(() => () => music.close(), [music]);
  useEffect(() => {
    if (tracks) music.setTracks(tracks);
  }, [music, tracks]);
  useEffect(() => music.setVolume(volume), [music, volume]);
  useEffect(() => {
    const visible = () => music.play(on && !document.hidden);
    visible();
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [music, on]);
  return playing;
}

type NowPlayingProps = { track: Track };

/** A small toast at the bottom left naming the track that just started: its title, and its artist
 *  when it has one. It goes by itself after NOW_PLAYING_MS. */
function NowPlaying({ track }: NowPlayingProps) {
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
      // Read from its words (a live region speaks its content, not a label).
      role="status"
      className={cn(
        "pointer-events-none fixed bottom-4 left-4 z-[95] flex max-w-xs items-center gap-3 rounded-xl border border-white/15 bg-black/95 px-4 py-2.5 shadow-xl transition duration-500",
        shown ? "translate-x-0 opacity-100" : "-translate-x-2 opacity-0",
      )}
    >
      <Music aria-hidden className="size-4 shrink-0 text-blue-400" />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-slate-100">
          <span className="sr-only">Now playing: </span>
          {title}
        </p>
        {artist && (
          <p className="truncate text-xs text-slate-400">
            <span className="sr-only">by </span>
            {artist}
          </p>
        )}
      </div>
    </div>
  );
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
