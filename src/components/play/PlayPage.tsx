// The player, as the Android app's (Player.kt): the loading screen while the session starts
// (Continue / Start over in the bar's place when there is an auto save), then the stream
// full-screen, with an in-game menu on Escape, the gamepad's Home button, or Select+Start: a
// panel over the paused game in the loading screen's overlay. Its pages save and load states
// into slots with screenshots, change disc and display filter; Cheats is a page in the panel, and
// Controllers a screen of its own over the game.
//
// The session, input, display filter and menu stack are the framework-free classes in
// src/lib/; this component sets them up once and renders their state.

import {
  Activity,
  Check,
  Disc3,
  Gamepad2,
  History,
  LogOut,
  type LucideIcon,
  Monitor,
  Play,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { ambient } from "../../lib/ambient";
import { AUTO_SLOT, api, type Game, type SaveSlot, type SessionInfo, type SystemSummary } from "../../lib/api";
import { clientCapabilities } from "../../lib/capabilities";
import { clientName, reportClientEvent } from "../../lib/clientEvents";
import { invalidate, q, queryClient } from "../../lib/data";
import { type Decoration, parseAspect, shouldFrame, windowInsets } from "../../lib/decoration";
import { FILTERS, type FilterMode, filterLabel, systemFilter, VideoFilter, withFilter } from "../../lib/filter";
import { goBack } from "../../lib/go";
import { unanswered } from "../../lib/graphql";
import { InputState, touchControlsWanted } from "../../lib/input";
import { LatencyHistory, type LatencyPoint, twoColumns } from "../../lib/latency";
import {
  CONNECT_TIMEOUT_MS,
  DISCONNECTED_GRACE_MS,
  describeConnecting,
  describeConnectionFailed,
  describeFirstPicture,
  describeLink,
  describeStart,
  ForwardOnly,
  followStart,
  loadingBackground,
  newStartId,
  RECONNECT_ATTEMPTS,
  reconnectsUsed,
  type StartStatus,
} from "../../lib/launch";
import { networkLabel } from "../../lib/link";
import { type Menu, type MenuItem, MenuStack } from "../../lib/menu";
import { listenNav } from "../../lib/nav";
import type { QualityNotice } from "../../lib/pipeline";
import type { ButtonName, Link } from "../../lib/protocol";
import { rtcIceServers, Session } from "../../lib/session";
import { type StatItem, StatsSampler } from "../../lib/stats";
import { ago } from "../../lib/time";
import Shell from "../Shell";
import { cn } from "../ui/cn";
import { SaveShot } from "../ui/SaveShot";
import { useToast } from "../ui/toast";
import { CheatsPage } from "./CheatsPage";
import { ControllersPage } from "./ControllersPage";
import { FilterPreview, pictureSize } from "./FilterPreview";
import { GameOverlay, releaseYear } from "./GameOverlay";
import { GRAPH_KEY, LatencyGraph } from "./LatencyGraph";
import { type LoadingProgress, LoadingScreen, type StartChoice } from "./LoadingScreen";
import { QualityChip } from "./QualityChip";
import { TouchController } from "./TouchController";
import { usePadFocus } from "./usePadFocus";

// The game menu's icons are the Android app's (Player.kt), so both menus read the same.
const ICONS: Record<string, LucideIcon> = {
  resume: Play,
  save: Check,
  load: History,
  cheats: Sparkles,
  controls: Gamepad2,
  display: Monitor,
  reset: RotateCcw,
  stats: Activity,
  quit: LogOut,
  disc: Disc3,
  check: Check,
};

/** Whether the stats overlay is on, kept across games as the Android app keeps it. */
const STATS_KEY = "sovemu.stats";
const statsWanted = () => typeof localStorage !== "undefined" && localStorage.getItem(STATS_KEY) === "1";

/** A page of the in-game menu drawn by its own component rather than the menu stack. */
type Page = "cheats" | "controllers";

const SLOTS = [1, 2, 3, 4];
/** Systems whose picture keeps its own shape rather than a TV's 4:3: the handhelds, and the
 *  Vectrex's portrait tube. */
const HANDHELDS = new Set([
  "gb",
  "gbc",
  "gba",
  "gamegear",
  "lynx",
  "ngp",
  "ngpc",
  "wswan",
  "wswanc",
  "virtualboy",
  "vectrex",
]);
/** How to leave a start that is slow, stuck or failed: the Android app's hint, for a browser. */
const MENU_HINT = "Menu: Esc / Select+Start";

interface Loaded {
  game: Game;
  system: SystemSummary | undefined;
  /** The artwork to frame the picture with, if its system has any. */
  decoration: Decoration | null;
}

/** The window's shape, kept up to date: framing depends on it. */
function useScreen(): { width: number; height: number } {
  const [screen, setScreen] = useState({ width: innerWidth, height: innerHeight });
  useEffect(() => {
    const resize = () => setScreen({ width: innerWidth, height: innerHeight });
    addEventListener("resize", resize);
    return () => removeEventListener("resize", resize);
  }, []);
  return screen;
}

function Player() {
  const toast = useToast();
  const gameId = Number(new URLSearchParams(location.search).get("game"));
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const menus = useRef<MenuStack | null>(null);
  menus.current ??= new MenuStack(rerender);

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  /** Why the game could not start, when it failed before the server reported a phase. */
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState<LoadingProgress | null>(null);
  /** `FCEUmm · 256×224 @ 60.10 fps`, once the emulator is up: the loading screen's status line. */
  const [streamInfo, setStreamInfo] = useState("");
  /** The screenshot of the save being continued, behind the loading screen. */
  const [saveShot, setSaveShot] = useState<string | null>(null);
  /** Where the player is, once the worker has checked the connection: the loading screen's chip. */
  const [network, setNetwork] = useState<string | null>(null);
  const [splash, setSplash] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [aspect, setAspect] = useState("4 / 3");
  const screen = useScreen();
  /** How the picture is drawn: through the canvas (a filter), else the video element, sharp or not. */
  const [drawn, setDrawn] = useState({ canvas: false, pixelated: true });
  const [stats, setStats] = useState<StatItem[] | null>(() => (statsWanted() ? [] : null));
  /** The worker changed the stream's quality: the notice at the top of the screen, for a moment. */
  const [quality, setQuality] = useState<QualityNotice | null>(null);
  // The graph's last minute, a copy of `history`'s points per sample so React redraws it.
  const [graph, setGraph] = useState<{ points: LatencyPoint[]; max: number; audioMax: number | null }>({
    points: [],
    max: 50,
    audioMax: null,
  });
  /** Continue or Start over, asked on the loading screen when there is an auto save. */
  const [choice, setChoice] = useState<StartChoice | null>(null);
  /** Cheats (in the menu's panel) or Controllers (over the game), while which the stack ignores the pad. */
  const [page, setPage] = useState<Page | null>(null);
  const pageOpen = useRef<Page | null>(null);
  pageOpen.current = page;
  const choosing = useRef(false);
  choosing.current = choice !== null;
  // On-screen controls: wanted on a touch screen with no pad or keyboard (the Android app's rule).
  const [touch, setTouch] = useState(false);
  const inputs = useRef<InputState | null>(null);
  const openMenu = useRef<() => void>(() => {});
  const onTouch = useCallback((button: ButtonName, down: boolean) => inputs.current?.touch(button, down), []);

  useEffect(() => {
    const stack = menus.current!;
    let info: SessionInfo | null = null;
    let session: Session | null = null;
    /** The first connection, made ready while the game loads, until it is sent (`connect`). */
    let prepared: Session | null = null;
    /** This game's ICE servers, from the start's first answer: every connection to it uses them. */
    let iceServers: RTCIceServer[] | null = null;
    let statsOn = statsWanted();
    let qualityTimer = 0;
    let everConnected = false;
    let lastFrames = 0;
    let stalledFor = 0;
    const input = new InputState();
    inputs.current = input;
    // Whether the on-screen controls are wanted, again whenever a pad comes or goes or a key that
    // plays the game is pressed.
    const touchscreen = matchMedia("(pointer: coarse)");
    const watching = new AbortController();
    const wantTouch = () =>
      setTouch(
        touchControlsWanted(
          touchscreen.matches,
          [...(navigator.getGamepads?.() ?? [])].filter(Boolean).length,
          input.keyboardUsed,
        ),
      );
    wantTouch();
    for (const event of ["gamepadconnected", "gamepaddisconnected", "keydown"]) {
      addEventListener(event, wantTouch, { signal: watching.signal });
    }
    touchscreen.addEventListener("change", wantTouch, { signal: watching.signal });
    const sampler = new StatsSampler();
    const history = new LatencyHistory();
    const filter = new VideoFilter(video.current!, canvas.current!);
    /** The filter for this game's system (docs/DISPLAY_FILTERS.md), the user's, kept on the server. */
    let filterMode: FilterMode = "SHARP";
    const showFilter = (mode: FilterMode) => {
      filterMode = mode;
      filter.setMode(mode);
      setDrawn({ canvas: filter.active, pixelated: filter.pixelated });
    };
    const timers: number[] = [];
    let stopped = false;
    /** The server's session has been asked to stop (Quit, or leaving the screen): once only. */
    let ended = false;
    /** After a game: its saves (the auto save), the home's recent row and its play count. */
    const played = () => invalidate(["game", gameId], ["home"], ["system"]);
    const end = () => {
      if (ended || !info) return;
      ended = true;
      void api
        .stopSession(info.id)
        .catch(() => {})
        .then(played);
    };
    let cleanup = () => {};

    void (async () => {
      const [game, systems, initialSlots] = await Promise.all([
        // Through the cache: coming from the games screen, most of this is already known.
        queryClient.fetchQuery(q.game(gameId)),
        queryClient.fetchQuery(q.systems()),
        api.saves(gameId),
      ]);
      if (stopped) return;
      // The mappings in force on this system (the controllers page edits them), and its filter.
      const [mappings, filters] = await Promise.all([
        queryClient.fetchQuery(q.controllerMappings(game.system)).catch(() => []),
        queryClient.fetchQuery(q.displayFilters()).catch(() => []),
      ]);
      if (stopped) return;
      const system = systems.find((s) => s.id === game.system);
      document.title = `${game.title} · SovEmu`;
      setLoaded({ game, system, decoration: game.decoration ?? null });
      input.analogSticks = !!system?.needsGpu;
      input.setMappings(mappings);
      showFilter(systemFilter(filters, game.system));

      // --- The session: start at once (the splash's choices show meanwhile), and follow the
      // start on the bar.
      const startId = newStartId();
      const bar = new ForwardOnly();
      const showProgress = (p: StartStatus) => {
        const view = describeStart(p);
        setProgress({
          label: view.label,
          detail: view.detail,
          percent: Math.round(bar.next(view.fraction) * 100),
          failed: p.phase === "FAILED",
        });
      };
      // Chosen already on the game list (?start=continue, ?start=new, or a slot from the game
      // panel's saves, ?start=2): the question is skipped, and a save to continue from is loaded
      // by the start itself rather than by a request of its own once it is ready.
      const chosen = new URLSearchParams(location.search).get("start");
      const slot = chosen !== null && /^\d+$/.test(chosen) ? Number(chosen) : null;
      const hasSlot = (n: number) => initialSlots.some((s) => s.slot === n);
      let startedFrom =
        slot !== null && hasSlot(slot) ? slot : chosen === "continue" && hasSlot(AUTO_SLOT) ? AUTO_SLOT : null;
      // The start answers at once and is followed to the end even if the player leaves
      // meanwhile, so that its session can be stopped. Its first answer carries this game's ICE
      // servers: the connection is made ready (the offer, its candidates gathered) while the
      // game loads, and sent once it is ready.
      const starting = followStart({
        begin: () => api.beginSession(gameId, startId, startedFrom),
        progress: () => api.startProgress(startId),
        onStatus: (p) => {
          if (stopped) return;
          showProgress(p);
          if (!iceServers) {
            iceServers = rtcIceServers(p.iceServers);
            prepared = new Session(video.current!, input, {}, { iceServers });
            prepared.prepare().catch(() => {
              /* `connect` meets the same failure, and reconnects */
            });
          }
        },
        unanswered,
      }).then((s) => {
        // The bar stays for the last stretch: the game's first picture (`begin`).
        info = s;
        // The player left while the game was loading: it is not wanted any more.
        if (stopped) end();
        setAspect(HANDHELDS.has(game.system) ? `${s.width} / ${s.height}` : "4 / 3");
        setStreamInfo(`${s.core} · ${s.width}×${s.height} @ ${s.fps.toFixed(2)} fps`);
        return s;
      });
      starting.catch((e) => {
        prepared?.close();
        prepared = null;
        showProgress({ phase: "FAILED", elapsedMs: 0, phaseMs: 0, error: (e as Error).message });
        setProgress((p) => p && { ...p, percent: 0 });
      });

      async function begin(slot: number | null) {
        setChoice(null);
        if (slot !== null) setSaveShot(initialSlots.find((x) => x.slot === slot)?.screenshotUrl ?? null);
        let s: SessionInfo;
        try {
          s = await starting;
        } catch (e) {
          setStatus(`Could not start: ${(e as Error).message}`);
          return;
        }
        if (stopped) return;
        // The start loaded it already when it was chosen before the game started.
        const loaded = slot !== null && slot === startedFrom;
        startedFrom = null;
        if (slot !== null && !loaded) {
          await api.loadState(s.id, slot).catch((e) => toast(`Could not load: ${e.message}`));
        }
        stack.close();
        // The splash stays until the game has drawn: a console's BIOS can boot for seconds, and
        // a save is only loaded once the game is up. The bar counts the wait meanwhile.
        let waitingFrom = performance.now();
        // The worker checks the connection before it sends a picture (`link`, #243): the bar
        // follows the check, then the wait for the first picture.
        let link: Link | null = null;
        // Reconnects in a row: a failed connection is made again (`RECONNECT_ATTEMPTS`), and one
        // that stayed up earns them back (`reconnectsUsed`).
        let attempt = 0;
        // When the current connection connected, if it has.
        let connectedAt: number | null = null;
        let pictured = false;
        const showWaiting = () => {
          const view =
            link?.state === "probing"
              ? describeLink(link)
              : !link
                ? describeConnecting(performance.now() - waitingFrom, attempt)
                : describeFirstPicture(performance.now() - waitingFrom);
          setProgress({
            label: view.label,
            detail: view.detail,
            percent: Math.round(bar.next(view.fraction) * 100),
            failed: false,
          });
        };
        showWaiting();
        const waiting = window.setInterval(showWaiting, 500);
        timers.push(waiting);
        const firstPicture = () => {
          pictured = true;
          window.clearInterval(waiting);
          setProgress(null);
          setSplash(false);
          // Once there is a game to play: over the loading screen it would sit on its text.
          toast("Menu: Escape or Select+Start · Hold Tab / Select+R to fast-forward, Backspace / Select+L to rewind");
        };
        const v = video.current!;
        if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(firstPicture);
        else v.addEventListener("loadeddata", firstPicture, { once: true });

        // A connection not made in time, or disconnected for too long, is made again: the
        // worker takes a new offer in place of the client it had.
        let watchdog = 0;
        const arm = (ms: number) => {
          window.clearTimeout(watchdog);
          watchdog = window.setTimeout(() => reconnect(), ms);
          timers.push(watchdog);
        };
        const reconnect = () => {
          window.clearTimeout(watchdog);
          if (stopped) return;
          attempt = reconnectsUsed(attempt, connectedAt == null ? null : performance.now() - connectedAt);
          if (attempt >= RECONNECT_ATTEMPTS) {
            session?.close();
            window.clearInterval(waiting);
            if (pictured) {
              setStatus("Lost the connection to the game");
            } else {
              const view = describeConnectionFailed();
              setProgress({ label: view.label, detail: view.detail, percent: 0, failed: true });
            }
            return;
          }
          attempt += 1;
          if (pictured) toast("Reconnecting…");
          connect();
        };
        const connect = () => {
          session?.close();
          link = null;
          connectedAt = null;
          waitingFrom = performance.now();
          // The first connection was made ready while the game loaded; a reconnect is a new
          // one with the same ICE servers.
          const current: Session = prepared ?? new Session(v, input, {}, { iceServers: iceServers ?? [] });
          prepared = null;
          current.events = {
            onState: (state) => {
              if (session !== current) return; // a connection already replaced
              if (state === "failed" || state === "disconnected") {
                const lost = everConnected ? "CONNECTION_LOST" : "CONNECTION_FAILED";
                reportClientEvent(lost, `WebRTC ${state}`, s.id);
              }
              if (state === "connected") {
                window.clearTimeout(watchdog);
                everConnected = true;
                connectedAt ??= performance.now();
                filter.start();
                if (!pictured) showWaiting();
              }
              // Disconnected often recovers by itself; failed never does.
              if (state === "disconnected") arm(DISCONNECTED_GRACE_MS);
              if (state === "failed") reconnect();
            },
            onLink: (l) => {
              if (session !== current) return;
              link = l;
              setNetwork(networkLabel(l.path));
              if (!pictured) showWaiting();
            },
            onQuality: (notice) => {
              setQuality(notice);
              window.clearTimeout(qualityTimer);
              qualityTimer = window.setTimeout(() => setQuality(null), QUALITY_NOTICE_MS);
            },
          };
          session = current;
          arm(CONNECT_TIMEOUT_MS);
          current
            .connect(async (sdp) => api.answer(s.id, sdp, clientName(), await clientCapabilities()))
            .catch((e) => {
              if (session !== current) return;
              reportClientEvent("CONNECTION_FAILED", `offer: ${(e as Error).message}`, s.id);
              reconnect();
            });
        };
        setPlaying(true);
        connect();
      }

      async function quit() {
        session?.close();
        if (info && !ended) {
          ended = true;
          await api.stopSession(info.id).catch(() => {});
          void played();
        }
        // Back to where the game was opened from (Home, or the system's games), as the Android app.
        goBack(`/system/?id=${encodeURIComponent(game.system)}`);
      }

      // --- Menus
      const slotItems = (
        slots: SaveSlot[],
        numbers: number[],
        onPick: (slot: number) => void,
        emptyEnabled: boolean,
      ): MenuItem[] =>
        numbers.map((n) => {
          const s = slots.find((x) => x.slot === n);
          return {
            label: n === AUTO_SLOT ? "Auto save" : `Slot ${n}`,
            detail: s ? `Saved ${ago(s.savedAt)}` : "Empty",
            image: s?.screenshotUrl ?? "",
            imageAspect: s?.screenshotAspect ?? undefined,
            disabled: !s && !emptyEnabled,
            run: () => onPick(n),
          };
        });

      async function saveMenu() {
        const slots = await api.saves(gameId);
        stack.push({
          title: "Save to a slot",
          items: slotItems(
            slots,
            SLOTS,
            async (slot) => {
              if (!info) return;
              try {
                await api.saveState(info.id, slot);
                void invalidate(["game", gameId, "saves"]);
                stack.close();
                toast(`Saved to slot ${slot}`);
              } catch (e) {
                toast(`Save failed: ${(e as Error).message}`);
              }
            },
            true,
          ),
        });
      }

      async function loadMenu() {
        const slots = await api.saves(gameId);
        stack.push({
          title: "Load a save",
          items: slotItems(
            slots,
            [AUTO_SLOT, ...SLOTS],
            async (slot) => {
              if (!info) return;
              try {
                await api.loadState(info.id, slot);
                stack.close();
                toast(slot === AUTO_SLOT ? "Loaded the auto save" : `Loaded slot ${slot}`);
              } catch (e) {
                toast(`Load failed: ${(e as Error).message}`);
              }
            },
            false,
          ),
        });
      }

      // The Android app marks the filter in use with a check, and says only its name once chosen.
      const filterMenu = () =>
        stack.push({
          title: "Display filter",
          // The paused game drawn with the selected filter, beside the list, before it is chosen.
          previews: FILTERS.map((f) => f.mode),
          items: FILTERS.map(({ mode, label }) => ({
            label,
            icon: mode === filterMode ? "check" : "",
            run: async () => {
              // Shown at once (the paused game's frame is drawn again with it), and back to the
              // menu, never straight into the game; kept for the system, on every client, once
              // the server has it.
              const before = filterMode;
              showFilter(mode);
              stack.pop();
              stack.replace(gameMenu());
              try {
                await api.setDisplayFilter(game.system, mode);
                queryClient.setQueryData(q.displayFilters().queryKey, (list) =>
                  withFilter(list ?? [], game.system, mode),
                );
                toast(label);
              } catch (e) {
                showFilter(before);
                // The menu, if still on its main page, names the filter in use again.
                if (stack.open && stack.current?.menu.title === "") stack.replace(gameMenu());
                toast(`Could not keep the filter: ${(e as Error).message}`);
              }
            },
          })),
        });

      // A multi-disc game: the discs, the one in the tray marked; picking another swaps it.
      const discMenu = (): Menu => ({
        title: "Change disc",
        items: Array.from({ length: info?.discs ?? 1 }, (_, i) => i + 1).map((n) => ({
          label: info?.disc === n ? `Disc ${n} · in the console` : `Disc ${n}`,
          icon: "disc",
          run: async () => {
            if (!info) return;
            try {
              await api.setDisc(info.id, n);
              info = { ...info, disc: n };
              stack.close();
              toast(`Disc ${n} is in`);
            } catch (e) {
              toast(`Could not change disc: ${(e as Error).message}`);
            }
          },
        })),
      });

      // The main page has no heading: the game's title is the overlay's, top left.
      const gameMenu = (): Menu => ({
        title: "",
        items: [
          { label: "Resume", icon: "resume", run: () => stack.close() },
          { label: "Save state", icon: "save", run: saveMenu },
          { label: "Load state", icon: "load", run: loadMenu },
          ...((info?.discs ?? 1) > 1
            ? [
                {
                  label: `Change disc · disc ${info?.disc} of ${info?.discs}`,
                  icon: "disc",
                  run: () => stack.push(discMenu()),
                },
              ]
            : []),
          { label: "Cheats", icon: "cheats", run: () => setPage("cheats") },
          {
            label: "Controllers",
            icon: "controls",
            // A screen of its own over the game, as the Android app's: the menu closes.
            run: () => {
              stack.close();
              setPage("controllers");
            },
          },
          {
            label: "Display filter",
            icon: "display",
            detail: filterLabel(filterMode),
            run: filterMenu,
          },
          // The web's own: the Android app has no Reset.
          {
            label: "Reset",
            icon: "reset",
            run: async () => {
              if (info) await api.resetSession(info.id);
              stack.close();
              toast("Reset");
            },
          },
          {
            label: statsOn ? "Hide stats" : "Show stats",
            icon: "stats",
            detail: STATS_WARNING,
            // Remembered for every game, and the menu stays open on its new label.
            run: () => {
              statsOn = !statsOn;
              localStorage.setItem(STATS_KEY, statsOn ? "1" : "0");
              if (!statsOn) history.clear();
              setStats(statsOn ? [] : null);
              stack.replace(gameMenu());
            },
          },
          { label: "Quit game", icon: "quit", divider: true, run: quit },
        ],
      });

      // Chosen already on the game list: no question. Otherwise, with an auto save, Continue or
      // Start over on the loading screen; with none, the game starts at once.
      const auto = initialSlots.find((s) => s.slot === AUTO_SLOT);
      if (slot !== null && hasSlot(slot)) void begin(slot);
      else if (chosen === "continue" && auto) void begin(AUTO_SLOT);
      else if (chosen !== null || !auto) void begin(null);
      else {
        setSaveShot(auto.screenshotUrl ?? null);
        setChoice({
          onContinue: () => void begin(AUTO_SLOT),
          onStartOver: () => {
            setSaveShot(null);
            void begin(null);
          },
          onBack: () => void quit(),
        });
      }

      // Menu navigation. While playing with no menu open, game keys must not drive menus.
      // Escape both opens the menu and means Back: the press that opened it must not also
      // close it on the next frame.
      let swallowBack = false;
      const nav = listenNav((action) => {
        if (action === "back" && swallowBack) return void (swallowBack = false);
        // A page (cheats, controllers) or the start's question drives its own focus.
        if (pageOpen.current || choosing.current) return;
        // Before the game is up there is nothing to resume: Back leaves, as on Android.
        if (action === "back" && !session && !stack.open) return void quit();
        if (session && !stack.open) return;
        stack.handle(action);
      });

      // Whether something is over the game: the menu, or one of its pages.
      const covered = () => stack.open || pageOpen.current !== null;
      // Opening the menu while playing: Escape, gamepad Home, or Select+Start together.
      const onKey = (e: KeyboardEvent) => {
        if (session && !covered() && e.code === "Escape") {
          e.preventDefault();
          swallowBack = true;
          stack.push(gameMenu());
        }
      };
      addEventListener("keydown", onKey);
      // The on-screen controls' menu button: the way out of a game on a phone.
      openMenu.current = () => {
        if (session && !covered()) stack.push(gameMenu());
      };
      let comboHeld = false;
      const watchPads = () => {
        if (stopped) return;
        if (session) {
          const combo = [...(navigator.getGamepads?.() ?? [])].some(
            (p) => p && (p.buttons[16]?.pressed || (p.buttons[8]?.pressed && p.buttons[9]?.pressed)),
          );
          if (combo && !comboHeld && !covered()) stack.push(gameMenu());
          comboHeld = combo;
          session.suspended = covered();
        }
        requestAnimationFrame(watchPads);
      };
      requestAnimationFrame(watchPads);

      timers.push(
        window.setInterval(async () => {
          if (!session) return;
          // A picture that stops while playing (not paused in the menu) is worth a report.
          const frames = video.current?.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
          // Not before the first picture: the worker checks the connection first, sending none.
          const stalled = everConnected && frames > 0 && !covered() && frames === lastFrames;
          stalledFor = stalled ? stalledFor + 1 : 0;
          lastFrames = frames;
          if (stalledFor === STALL_SECONDS && info) {
            reportClientEvent("STREAM_STALLED", `no new picture for ${STALL_SECONDS} s`, info.id);
          }
          // Sampled whether or not the overlay is open: the worker adapts the video bitrate to
          // how this client keeps up, and logs its view beside its own health lines.
          const { items, numbers, facts, audioMs } = await sampler.sample(session);
          session.sendStats(numbers);
          session.setFacts(facts);
          if (!statsOn) return;
          setStats(items);
          history.push({
            measured: numbers.input_to_frame_ms ?? NaN,
            estimate: numbers.estimate_ms ?? NaN,
            audio: audioMs ?? NaN,
          });
          setGraph({ points: [...history.points], max: history.scaleMax, audioMax: history.audioScaleMax });
        }, 1000),
      );

      // Leaving the page ends the session (which writes the auto save) rather than waiting for
      // the idle timeout.
      const onPageHide = () => {
        if (info && !ended) {
          ended = true;
          api.stopSessionOnUnload(info.id);
        }
      };
      addEventListener("pagehide", onPageHide);

      cleanup = () => {
        nav.stop();
        removeEventListener("keydown", onKey);
        removeEventListener("pagehide", onPageHide);
      };
    })().catch((e: unknown) => {
      // The game could not be read (an unknown or missing `?game`, or the server unreachable):
      // say so where "Starting…" was, as a failed start does.
      if (!stopped) setStatus(`Could not start: ${e instanceof Error ? e.message : String(e)}`);
    });

    // Leaving the screen (Back, a link) ends the game as closing the page would: the stream, the
    // listeners, and the server's session, which writes the auto save.
    return () => {
      stopped = true;
      timers.forEach(clearTimeout);
      clearTimeout(qualityTimer);
      cleanup();
      session?.close();
      prepared?.close();
      filter.stop();
      watching.abort();
      input.dispose();
      end();
    };
  }, []);

  const stack = menus.current;
  const top = stack.current;
  const color = loaded?.system?.color ?? "#4169e1";
  const frame =
    loaded?.decoration && shouldFrame(screen.width, screen.height, parseAspect(aspect)) ? loaded.decoration : null;
  const overlay = {
    title: loaded?.game.title ?? "",
    rating: loaded?.game.rating ?? null,
    system: loaded?.system?.name ?? loaded?.game.system ?? "",
    year: releaseYear(loaded?.game.releaseDate),
    network,
    status: streamInfo,
  };
  // The menu's panel shows over the game, and over the loading screen once a session is up.
  const menuShown = !!top || page === "cheats";
  // A paused game (a menu or page open over it) may have the screensaver over it, as on Android.
  const paused = menuShown || page === "controllers";
  useEffect(() => {
    ambient.setGamePaused(paused);
    return () => ambient.setGamePaused(false);
  }, [paused]);

  return (
    <main className="fixed inset-0 grid place-items-center bg-black">
      {/* One video and one canvas, framed or not: the stream and the display filter hold on to
          the elements they were given when the screen opened, and the decoration only arrives
          with the game's details, after that. Two layouts with an element each swapped them
          for new, empty ones, and the picture played into a video nobody saw. */}
      <div
        className={cn("relative", !frame && "h-full max-h-dvh w-auto max-w-full")}
        style={
          frame
            ? // The decoration fitted to the screen, the picture (its shape kept) in its window,
              // the artwork drawn over the picture's edges.
              {
                aspectRatio: `${frame.width} / ${frame.height}`,
                width: `min(100vw, calc(100dvh * ${frame.width} / ${frame.height}))`,
              }
            : { aspectRatio: aspect }
        }
      >
        <div className={cn("absolute", !frame && "inset-0")} style={frame ? windowInsets(frame) : undefined}>
          <video
            ref={video}
            autoPlay
            playsInline
            className={cn(
              "absolute inset-0 size-full",
              drawn.pixelated && "pixelated",
              frame ? "object-contain" : "object-fill",
              drawn.canvas && "opacity-0",
            )}
          />
          <canvas
            ref={canvas}
            className={cn("absolute inset-0 size-full", frame && "object-contain", !drawn.canvas && "hidden")}
          />
        </div>
        {frame && (
          <img
            src={frame.url}
            alt=""
            draggable={false}
            className="pointer-events-none absolute inset-0 size-full select-none"
          />
        )}
      </div>

      {/* The start, laid out as the Android app's (Player.kt's Splash). */}
      {splash && (
        <LoadingScreen
          {...overlay}
          color={color}
          background={loadingBackground(saveShot, loaded?.game.image, loaded?.game.cover ?? loaded?.game.thumb)}
          progress={progress}
          error={status}
          hint={MENU_HINT}
          choice={choice}
          covered={menuShown}
        />
      )}

      {/* The in-game menu: a panel centred in the loading screen's overlay, over the paused game.
          Navigation is the stack's (pad and keyboard through listenNav); Cheats is a page of its
          own in the same panel. */}
      {menuShown && loaded && (
        <GameOverlay {...overlay}>
          <MenuPanel
            stack={stack}
            cheats={page === "cheats" ? loaded.game.id : null}
            onCheatsBack={() => setPage(null)}
            video={video.current}
            contain={!!frame}
          />
        </GameOverlay>
      )}

      {page === "controllers" && (
        <div className="absolute inset-0 grid place-items-center bg-black/55">
          <ControllersPage input={inputs.current} system={loaded?.game.system ?? null} onClose={() => setPage(null)} />
        </div>
      )}

      {/* Shown once the session is ready, before the first picture (some games wait for a
          button); hidden while a menu is open: the menu is touched directly, and a held button
          is let go. */}
      {touch && playing && !top && !page && <TouchController onButton={onTouch} onMenu={() => openMenu.current()} />}

      {quality && <QualityChip notice={quality} />}

      {stats && <StatsOverlay stats={stats} graph={graph} />}
    </main>
  );
}

type MenuPanelProps = {
  stack: MenuStack;
  /** The game whose cheats the panel shows in place of the stack's page, or null. */
  cheats: number | null;
  onCheatsBack: () => void;
  /** The game's video element, for a display filter page's preview. */
  video: HTMLVideoElement | null;
  /** Whether the picture keeps its own shape in the element (a decoration frames it). */
  contain: boolean;
};

/**
 * The menu's panel, as the Android app's: 360 px on the main page (which has no heading: the
 * game is named top left), 480 px on the others, each headed by its name.
 */
function MenuPanel({ stack, cheats, onCheatsBack, video, contain }: MenuPanelProps) {
  const top = stack.current;
  const panel = useRef<HTMLDivElement>(null);
  usePadFocus(panel, { enabled: cheats !== null, onBack: onCheatsBack });
  // The cheats page starts on its first control.
  useEffect(() => {
    if (cheats !== null) panel.current?.querySelector<HTMLElement>("[data-first]")?.focus();
  }, [cheats]);
  const heading = cheats !== null ? "Cheats" : top?.menu.title;
  const main = cheats === null && !heading;
  const previews = cheats === null ? top?.menu.previews : undefined;
  const previewed = previews && top ? previews[top.index] : undefined;
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={heading || "Game menu"}
      className={cn(
        "grid max-h-full max-w-full gap-0.5 rounded-2xl border border-edge bg-panel p-3",
        main ? "w-[360px]" : previews ? "w-[720px]" : "w-[480px]",
      )}
    >
      {heading && <h2 className="truncate p-2 font-bold">{heading}</h2>}
      {cheats !== null ? (
        <CheatsPage gameId={cheats} />
      ) : (
        <div className={cn(previews && "grid grid-cols-[260px_1fr] items-start gap-3")}>
          <ul
            className="grid max-h-[70vh] content-start gap-0.5 overflow-y-auto"
            role="listbox"
            aria-label={heading || "Game menu"}
          >
            {top?.menu.items.map((item, i) => (
              <MenuRow key={`${item.label}-${i}`} item={item} on={i === top.index} onPick={() => stack.activate(i)} />
            ))}
          </ul>
          {video && previewed && <FilterPreview video={video} mode={previewed} drawn={pictureSize(video, contain)} />}
        </div>
      )}
    </div>
  );
}

type MenuRowProps = { item: MenuItem; on: boolean; onPick: () => void };

/** A row: an icon (or its space, so a list with one marked lines up), the label and a detail. */
function MenuRow({ item, on, onPick }: MenuRowProps) {
  const Icon = item.icon ? ICONS[item.icon] : null;
  const slot = item.image !== undefined;
  return (
    <li
      role="option"
      aria-selected={on}
      aria-disabled={item.disabled}
      onClick={onPick}
      className={cn(
        "flex cursor-pointer items-center rounded-[10px] px-3",
        slot ? "h-[72px] gap-3.5 px-2.5" : "min-h-11 gap-3",
        // The Android app's highlight: the accent, not the system's colour.
        on ? "bg-accent/45" : "hover:bg-white/5",
        item.disabled && "cursor-default opacity-40",
        item.divider && "relative mt-2.5 before:absolute before:inset-x-0 before:-top-1.5 before:h-px before:bg-edge",
      )}
    >
      {slot ? (
        <div
          className="relative h-14 shrink-0 overflow-hidden rounded-md border border-white/10 bg-black"
          style={{ aspectRatio: item.imageAspect ?? 4 / 3 }}
        >
          {item.image && <SaveShot url={item.image} aspect={item.imageAspect} />}
        </div>
      ) : Icon ? (
        <Icon className={cn("size-[18px] shrink-0", on ? "text-white" : "text-slate-400")} />
      ) : (
        <span className="size-[18px] shrink-0" />
      )}
      <div className={cn("min-w-0", item.detail && !slot && "py-1.5")}>
        <div className={cn("truncate", slot && "font-semibold")}>{item.label}</div>
        {item.detail && (
          <div className={cn("truncate text-slate-400", slot ? "text-[13px]" : "text-xs")}>{item.detail}</div>
        )}
      </div>
    </li>
  );
}

type StatsOverlayProps = {
  stats: StatItem[];
  graph: { points: LatencyPoint[]; max: number; audioMax: number | null };
};

/**
 * Latency and stream health over the game, as the Android app's: a panel top left, its rows in
 * two columns (the first filled top to bottom, then the second), a jewel in each graphed line's
 * colour beside its value, above the last minute's graph and the warning.
 */
function StatsOverlay({ stats, graph }: StatsOverlayProps) {
  const value = (item: StatItem) => (
    <dd className="flex items-center justify-end gap-1 text-right whitespace-nowrap tabular-nums">
      {GRAPH_KEY[item.label] && (
        <span aria-hidden className="size-1.5 rounded-full" style={{ background: GRAPH_KEY[item.label] }} />
      )}
      {item.value}
    </dd>
  );
  return (
    <div className="pointer-events-none absolute top-4 left-4 w-max max-w-[calc(100%-2rem)] rounded-lg bg-black/70 px-2 py-1.5 font-mono text-[10px] leading-3">
      <dl className="grid grid-cols-[auto_auto_auto_auto] gap-x-2">
        {twoColumns(stats).map(([left, right]) => (
          <div key={left.label} className="contents">
            <dt className="text-slate-400">{left.label}</dt>
            <div className="contents [&>dd]:pr-3.5">{value(left)}</div>
            {right ? (
              <>
                <dt className="text-slate-400">{right.label}</dt>
                {value(right)}
              </>
            ) : (
              <div className="col-span-2" />
            )}
          </div>
        ))}
      </dl>
      <LatencyGraph points={graph.points} capacity={60} max={graph.max} audioMax={graph.audioMax} />
      <p className="mt-[3px] font-sans text-[9px] leading-[11px] text-slate-400">{STATS_WARNING}</p>
    </div>
  );
}

/** How long a notice of a change in quality stays at the top of the screen (Sovereign's 5 s). */
const QUALITY_NOTICE_MS = 5000;

/** Shown where stats are turned on and on the overlay: they cost a little every second. */
const STATS_WARNING = "Showing stats can affect game performance.";

/** Seconds without a new video frame, while playing, before it is reported as a stall. */
const STALL_SECONDS = 3;

export default function PlayPage() {
  return (
    <Shell>
      <Player />
    </Shell>
  );
}
