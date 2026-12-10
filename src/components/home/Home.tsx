// Home: a hero of featured games over rows (continue playing, systems, recently added, top rated), laid out
// as Sovereign's home. A pad or the keyboard moves between rows (up/down) and along them
// (left/right); A opens; X (or /) searches every system; Start rescans. The hero's Details and
// every game card, Continue playing's too, open the game's panel (the system page's: Continue or
// Play, saves, patches, favourite, collections) here over Home (`?details=`): details never take
// the player away. Up and down (and the shoulders) scroll it. Back from a game comes back to it
// open, and closing it gives the focus back to what opened it. System cards still go to the
// system's page.

import { useQuery } from "@tanstack/react-query";
import { FolderHeart, Gamepad2, Heart, History, Sparkles, Star } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AUTO_SLOT, api, type Collection, type Game, type HomeFeed, type SystemSummary } from "../../lib/api";
import { invalidate, q } from "../../lib/data";
import { go } from "../../lib/go";
import { type Focus, homeGame, moveFocus, panelScroll, type RowShape, startFocus } from "../../lib/home";
import { holdLandscape, pageLandscape } from "../../lib/landscape";
import { scrollMotion } from "../../lib/motion";
import { listenNav } from "../../lib/nav";
import { GamePanel } from "../browse/GamePanel";
import Shell from "../Shell";
import SideNav, { NAV_SPACE } from "../SideNav";
import { Unreachable } from "../Unreachable";
import { useToast } from "../ui/toast";
import { usePanelInUrl } from "../useGameInUrl";
import { Hero } from "./Hero";
import { GameCard, Row, SystemCard } from "./Row";

const HERO = 0;
const RECENT = 1;
const FAVOURITES = 2;
const SYSTEMS = 3;
const ADDED = 4;
const TOP_RATED = 5;
/** Each collection's row follows: the shared ones, then the user's own, each in name order. */
const COLLECTIONS = 6;

/** Home's panel, as the URL names it: a game's details (`?details=`). */
const PANELS = ["details"] as const;

/** Plays a game as a panel says: from the auto save, from the start, or from one save slot. */
// Play is the tap a phone's landscape lock needs (lib/landscape.ts).
const play = (g: Game, start: "continue" | "new" | number) => {
  void holdLandscape(pageLandscape());
  go(`/play/?game=${g.id}&start=${start}`);
};
/** Where the focus goes back to when a details panel closes: the hero's Details, or a card. */
const HERO_DETAILS = "[data-hero-details]";
const cardAt = (row: number, col: number) => `[data-row="${row}"][data-col="${col}"]`;
/** Opens the game's system. */
const browseSystem = (g: Game) => go(`/system/?id=${encodeURIComponent(g.system)}`);
const openSystem = (s: SystemSummary) => go(`/system/?id=${encodeURIComponent(s.id)}`);

function HomeScreen() {
  const toast = useToast();
  const home = useQuery(q.home());
  const allSystems = useQuery(q.systems());
  const lists = useQuery(q.collections());
  const feed: HomeFeed | null = home.data ?? null;
  const systems: SystemSummary[] = useMemo(
    () => (allSystems.data ?? []).filter((s) => s.gameCount > 0),
    [allSystems.data],
  );
  const collections: Collection[] = useMemo(() => (lists.data ?? []).filter((c) => c.games.length > 0), [lists.data]);
  const [focus, setFocus] = useState<Focus>({ row: 0, cols: [0, 0, 0, 0, 0] });
  // Focus rings show once a pad or the keyboard is used, not for the mouse.
  const [navigating, setNavigating] = useState(false);
  // Collections are extra: the screen shows without them.
  const error = (home.error ?? allSystems.error)?.message ?? null;
  const load = useCallback(() => invalidate(["home"], ["systems"], ["collections"]), []);
  // The panel open over Home, as the URL names it: a game's details.
  const [panel, openPanel, closePanel] = usePanelInUrl(PANELS);

  // The game whose details are open. Held as it was opened, with the panel's own changes
  // (favourite, patch) applied, so a change that takes it out of its row (unfavouriting) does
  // not close it; named only by the URL (a reload), it is found in whichever row shows it.
  const detailsId = panel?.key === "details" ? panel.id : null;
  const [held, setHeld] = useState<Game | null>(null);
  const details =
    detailsId === null ? null : held?.id === detailsId ? held : feed && homeGame(feed, lists.data ?? [], detailsId);
  // Its system is the panel's colours; the last one stays while the panel slides out.
  const detailsSystem = (allSystems.data ?? []).find((s) => s.id === (details ?? held)?.system) ?? null;
  const slots = useQuery({ ...q.saves(detailsId ?? 0), enabled: detailsId !== null }).data ?? [];
  /** What the focus goes back to when the details close. */
  const detailsFrom = useRef(HERO_DETAILS);
  const openDetails = useCallback(
    (g: Game, from: string) => {
      detailsFrom.current = from;
      setHeld(g);
      openPanel("details", g.id);
    },
    [openPanel],
  );
  const closeDetails = useCallback(() => {
    setHeld((h) => h ?? details);
    closePanel();
  }, [closePanel, details]);
  const editDetails = (change: Partial<Game>) => details && setHeld({ ...details, ...change });

  const rows: RowShape[] = useMemo(
    () => [
      // The hero stops at its ends.
      { length: feed?.featured.length ?? 0 },
      // Every row of cards loops: right on the last card comes back to the first.
      { length: feed?.recent.length ?? 0, wraps: true },
      { length: feed?.favourites.length ?? 0, wraps: true },
      { length: systems.length, wraps: true },
      { length: feed?.added.length ?? 0, wraps: true },
      { length: feed?.topRated.length ?? 0, wraps: true },
      ...collections.map((c) => ({ length: c.games.length, wraps: true })),
    ],
    [feed, systems, collections],
  );
  // Start on the first row with something in it once the feed arrives.
  useEffect(() => {
    if (feed) setFocus(startFocus(rows));
  }, [feed]); // eslint-disable-line react-hooks/exhaustive-deps

  const heroIndex = focus.cols[HERO] ?? 0;
  const setHeroIndex = useCallback(
    (i: number) => setFocus((f) => ({ ...f, cols: f.cols.map((c, r) => (r === HERO ? i : c)) })),
    [],
  );

  const accept = useCallback(
    (f: Focus) => {
      if (!feed) return;
      const col = f.cols[f.row] ?? 0;
      if (f.row === HERO && feed.featured[col]) openDetails(feed.featured[col], HERO_DETAILS);
      if (f.row === SYSTEMS && systems[col]) openSystem(systems[col]);
      const row =
        f.row === RECENT
          ? feed.recent
          : f.row === ADDED
            ? feed.added
            : f.row === FAVOURITES
              ? feed.favourites
              : f.row === TOP_RATED
                ? feed.topRated
                : collections[f.row - COLLECTIONS]?.games;
      if (row?.[col]) openDetails(row[col], cardAt(f.row, col));
    },
    [feed, systems, collections, openDetails],
  );

  // Pad and keyboard. The handler reads the latest state through a ref.
  const latest = useRef({ focus, rows, accept, details, slots });
  latest.current = { focus, rows, accept, details, slots };
  const closeDetailsRef = useRef(closeDetails);
  closeDetailsRef.current = closeDetails;
  useEffect(() => {
    const nav = listenNav(async (action) => {
      const { focus, rows, accept, details, slots } = latest.current;
      // A details panel, while open, has the pad to itself: A plays (as on a system page), B
      // closes, and up and down (the shoulders a page at a time) scroll it, so the description
      // and the saves under its buttons can be read and the title brought back.
      if (details) {
        if (action === "back") return closeDetailsRef.current();
        if (action === "accept") return play(details, slots.some((s) => s.slot === AUTO_SLOT) ? "continue" : "new");
        const list = document.querySelector<HTMLElement>("[data-panel-list]");
        const by = list && panelScroll(action, list.clientHeight);
        if (list && by) list.scrollBy({ top: by, behavior: scrollMotion() });
        return;
      }
      if (action === "accept") return accept(focus);
      if (action === "search") return void go("/search/");
      if (action === "menu") {
        toast("Rescanning the library…");
        try {
          const r = await api.scan();
          toast(`Library rescanned: ${r.added} added, ${r.removed} removed`);
        } catch {
          toast("Only an admin can rescan the library");
        }
        return void load();
      }
      setNavigating(true);
      setFocus(moveFocus(focus, action, rows));
    });
    return nav.stop;
  }, [load, toast]);

  // Keep the focused card on screen.
  useEffect(() => {
    if (!navigating) return;
    if (focus.row === HERO) return void scrollTo({ top: 0, behavior: scrollMotion() });
    document
      .querySelector(`[data-row="${focus.row}"][data-col="${focus.cols[focus.row]}"]`)
      ?.scrollIntoView({ block: "center", inline: "nearest", behavior: scrollMotion() });
  }, [focus, navigating]);

  const colorOf = (id: string) => systems.find((s) => s.id === id)?.color ?? "#4169e1";
  const shortOf = (id: string) => systems.find((s) => s.id === id)?.short ?? id.toUpperCase();
  const nameOf = (id: string) => systems.find((s) => s.id === id)?.name ?? shortOf(id);
  const focused = (row: number, col: number) => navigating && focus.row === row && focus.cols[row] === col;

  if (error) return <Unreachable message={error} onRetry={() => void load()} />;
  if (!feed)
    return (
      <div role="status" className="h-[60vh] animate-pulse bg-panel/40">
        <span className="sr-only">Loading</span>
      </div>
    );

  const empty = systems.length === 0;
  return (
    <main className="pb-28">
      <h1 className="sr-only">Home</h1>
      <Hero
        games={feed.featured}
        index={heroIndex}
        onIndex={setHeroIndex}
        focused={navigating && focus.row === HERO}
        color={colorOf}
        short={shortOf}
        name={nameOf}
        onDetails={(g) => openDetails(g, HERO_DETAILS)}
        onBrowse={browseSystem}
        paused={panel !== null}
        empty={empty}
      />
      <div className="relative z-10 -mt-8 grid grid-cols-1 gap-10">
        {feed.recent.length > 0 && (
          <Row title="Continue playing" icon={<History />}>
            {feed.recent.map((g, i) => (
              <GameCard
                key={g.id}
                game={g}
                row={RECENT}
                col={i}
                wide
                focused={focused(RECENT, i)}
                color={colorOf(g.system)}
                short={shortOf(g.system)}
                systemName={nameOf(g.system)}
                onOpen={() => openDetails(g, cardAt(RECENT, i))}
              />
            ))}
          </Row>
        )}
        {feed.favourites.length > 0 && (
          <Row title="Favourites" icon={<Heart />}>
            {feed.favourites.map((g, i) => (
              <GameCard
                key={g.id}
                game={g}
                row={FAVOURITES}
                col={i}
                focused={focused(FAVOURITES, i)}
                color={colorOf(g.system)}
                short={shortOf(g.system)}
                systemName={nameOf(g.system)}
                onOpen={() => openDetails(g, cardAt(FAVOURITES, i))}
              />
            ))}
          </Row>
        )}
        {systems.length > 0 && (
          <Row title="Systems" icon={<Gamepad2 />}>
            {systems.map((s, i) => (
              <SystemCard
                key={s.id}
                system={s}
                row={SYSTEMS}
                col={i}
                focused={focused(SYSTEMS, i)}
                onOpen={() => openSystem(s)}
              />
            ))}
          </Row>
        )}
        {feed.added.length > 0 && (
          <Row title="Recently added" icon={<Sparkles />}>
            {feed.added.map((g, i) => (
              <GameCard
                key={g.id}
                game={g}
                row={ADDED}
                col={i}
                focused={focused(ADDED, i)}
                color={colorOf(g.system)}
                short={shortOf(g.system)}
                systemName={nameOf(g.system)}
                onOpen={() => openDetails(g, cardAt(ADDED, i))}
              />
            ))}
          </Row>
        )}
        {feed.topRated.length > 0 && (
          <Row title="Top rated" icon={<Star />}>
            {feed.topRated.map((g, i) => (
              <GameCard
                key={g.id}
                game={g}
                row={TOP_RATED}
                col={i}
                focused={focused(TOP_RATED, i)}
                color={colorOf(g.system)}
                short={shortOf(g.system)}
                systemName={nameOf(g.system)}
                onOpen={() => openDetails(g, cardAt(TOP_RATED, i))}
              />
            ))}
          </Row>
        )}
        {collections.map((c, n) => (
          <Row key={c.id} title={c.name} icon={<FolderHeart />}>
            {c.games.map((g, i) => (
              <GameCard
                key={g.id}
                game={g}
                row={COLLECTIONS + n}
                col={i}
                focused={focused(COLLECTIONS + n, i)}
                color={colorOf(g.system)}
                short={shortOf(g.system)}
                systemName={nameOf(g.system)}
                onOpen={() => openDetails(g, cardAt(COLLECTIONS + n, i))}
              />
            ))}
          </Row>
        ))}
      </div>
      {detailsSystem && (
        <GamePanel
          game={details}
          system={detailsSystem}
          slots={slots}
          onClose={closeDetails}
          onPlay={(start) => details && play(details, start)}
          onFavourite={(favourite) => editDetails({ favourite })}
          onPatch={(patch) => editDetails({ patch })}
          returnFocus={() => document.querySelector<HTMLElement>(detailsFrom.current)?.focus({ preventScroll: true })}
        />
      )}
    </main>
  );
}

export default function Home() {
  return (
    <Shell>
      <SideNav section="home" />
      <div className={NAV_SPACE}>
        <HomeScreen />
      </div>
    </Shell>
  );
}
