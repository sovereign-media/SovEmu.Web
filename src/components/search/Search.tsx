// Search across every system: a field, and under it the matching games as a row per system, as
// Sovereign's search shows a row per kind. The server groups them (`searchBySystem`), the system
// with the best match first. Typing (or a pad's on-screen keyboard) searches after a pause; down
// or Enter goes into the first row, up from it comes back to the field; A opens a game's panel on
// its system's page. The heading sits on the brand's line, as a system page's does. The query is
// kept in the URL, so coming back from that page shows the same results.

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Gamepad2, Search as SearchIcon, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Game, SearchGroup, SystemSummary } from "../../lib/api";
import { q } from "../../lib/data";
import { go } from "../../lib/go";
import type { Focus } from "../../lib/home";
import { scrollMotion } from "../../lib/motion";
import { listenNav } from "../../lib/nav";
import { FIELD, fieldFocus, moveSearch, SEARCH_DELAY_MS } from "../../lib/search";
import { GameCard, Row } from "../home/Row";
import Shell from "../Shell";
import SideNav, { BRAND_LINE, NAV_SPACE } from "../SideNav";
import { cn } from "../ui/cn";

const browse = (g: Game) => go(`/system/?id=${encodeURIComponent(g.system)}&game=${g.id}`);

function SearchScreen() {
  const [text, setText] = useState(() => new URLSearchParams(location.search).get("q") ?? "");
  const systems: SystemSummary[] = useQuery(q.systems()).data ?? [];
  const field = useRef<HTMLInputElement>(null);

  // Ask after a pause in typing. Each text is its own query, so an earlier answer never
  // replaces a later one, and going back to a text shows its answer at once.
  const [asked, setAsked] = useState(() => text.trim());
  useEffect(() => {
    const words = text.trim();
    history.replaceState(null, "", words ? `?q=${encodeURIComponent(words)}` : location.pathname);
    const timer = setTimeout(() => setAsked(words), words ? SEARCH_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [text]);
  const answer = useQuery({ ...q.search(asked), enabled: asked !== "", placeholderData: keepPreviousData });
  const results: SearchGroup[] | null = asked ? (answer.data ?? null) : null;
  const error = answer.error?.message ?? null;
  const groups = results ?? [];
  const lengths = groups.map((g) => g.games.length);

  // The field, or a card: its row (a system) and the column each row was last left on. A focus
  // belongs to the results it was set on: new results start every row at its first card, and a
  // focus in the rows at the first row's.
  const [kept, setKept] = useState({ of: results, focus: fieldFocus([]) });
  const focus =
    kept.of === results
      ? kept.focus
      : { ...fieldFocus(lengths), row: kept.focus.row === FIELD || !groups.length ? FIELD : 0 };
  const setFocus = (next: Focus) => setKept({ of: results, focus: next });
  const at = focus.row;
  const col = at === FIELD ? FIELD : focus.cols[at];
  // What the pad's handler reads: the latest render's.
  const latest = useRef({ focus, groups, lengths, results });
  latest.current = { focus, groups, lengths, results };

  // The field has the browser's focus while it is the focus; a card has the ring.
  useEffect(() => {
    if (at === FIELD) return void field.current?.focus();
    field.current?.blur();
    document
      .querySelector(`[data-row="${at}"][data-col="${col}"]`)
      ?.scrollIntoView({ block: "center", inline: "nearest", behavior: scrollMotion() });
  }, [at, col]);

  useEffect(() => {
    const nav = listenNav((action) => {
      const { focus, groups, lengths, results } = latest.current;
      const setFocus = (next: Focus) => setKept({ of: results, focus: next });
      if (action === "accept") {
        if (focus.row === FIELD) return setFocus(moveSearch(focus, "down", lengths));
        const g = groups[focus.row]?.games[focus.cols[focus.row]];
        return g && browse(g);
      }
      if (action === "back") {
        if (focus.row !== FIELD) return setFocus({ ...focus, row: FIELD });
        return void go("/");
      }
      setFocus(moveSearch(focus, action, lengths));
    });
    return nav.stop;
  }, []);

  const colorOf = (id: string) => systems.find((s) => s.id === id)?.color ?? "#4169e1";
  const shortOf = (id: string) => systems.find((s) => s.id === id)?.short ?? id.toUpperCase();
  const nameOf = (id: string) => systems.find((s) => s.id === id)?.name ?? shortOf(id);

  return (
    <main className="px-6 pt-10 pb-28 md:px-8 md:pt-0">
      {/* On the brand's line, where there is one. */}
      <h1 className={cn("mb-6 flex items-center text-3xl font-bold text-white md:mb-4", BRAND_LINE)}>Search</h1>
      <div className="relative max-w-2xl">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-slate-500" />
        <input
          ref={field}
          type="search"
          value={text}
          autoFocus
          enterKeyHint="search"
          aria-label="Search every system"
          placeholder="Search every system: titles, makers, genres"
          onChange={(e) => setText(e.target.value)}
          onFocus={() => focus.row !== FIELD && setFocus({ ...focus, row: FIELD })}
          onKeyDown={(e) => {
            if ((e.key === "ArrowDown" || e.key === "Enter") && groups.length) {
              e.preventDefault();
              setFocus(moveSearch(focus, "down", lengths));
            }
            if (e.key === "Escape" && text) {
              e.preventDefault();
              setText("");
            }
          }}
          className="h-12 w-full rounded-full border border-white/15 bg-black/30 pr-12 pl-12 text-base text-slate-100 outline-none placeholder:text-slate-500 focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/60 [&::-webkit-search-cancel-button]:hidden"
        />
        {text && (
          <button
            type="button"
            aria-label="Clear"
            onClick={() => {
              setText("");
              field.current?.focus();
            }}
            className="absolute top-1/2 right-3 grid size-8 -translate-y-1/2 cursor-pointer place-items-center rounded-full text-slate-400 hover:bg-white/10"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <p className="mt-4 h-5 text-sm text-slate-400" aria-live="polite">
        {error ?? (results?.length === 0 ? "No games match. Try fewer words." : "")}
        {/* What a screen reader hears when results arrive; the rows below show them. */}
        {!error && !!results?.length && (
          <span className="sr-only">
            {results.length === 1 ? "1 game" : `${results.length} games`} in{" "}
            {groups.length === 1 ? "1 system" : `${groups.length} systems`}
          </span>
        )}
      </p>
      {/* A row per system, edge to edge as Home's rows are. */}
      <div className="-mx-6 mt-4 grid gap-6 md:-mx-8">
        {groups.map((group, row) => (
          <Row key={group.system} title={nameOf(group.system)} icon={<Gamepad2 />}>
            {group.games.map((g, col) => (
              <GameCard
                key={g.id}
                game={g}
                row={row}
                col={col}
                focused={at === row && focus.cols[row] === col}
                color={colorOf(g.system)}
                short={shortOf(g.system)}
                systemName={nameOf(g.system)}
                onOpen={() => browse(g)}
              />
            ))}
          </Row>
        ))}
      </div>
    </main>
  );
}

export default function Search() {
  return (
    <Shell>
      <SideNav section="search" />
      <div className={NAV_SPACE}>
        <SearchScreen />
      </div>
    </Shell>
  );
}
