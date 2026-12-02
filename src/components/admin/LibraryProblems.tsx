// The library's problems, on the Library page: duplicates, games missing a disc, and files no
// system plays, a tab per kind with its count, its systems to narrow to, and its games. The kind
// and system are kept in the URL. (What games lack in information, artwork and videos is on the
// Game information page.)

import { useQuery } from "@tanstack/react-query";
import { CircleAlert, RefreshCw } from "lucide-react";
import { useState } from "react";
import { detailText, itemName, KINDS, kindFrom, type ProblemKind, tally } from "../../lib/attention";
import { invalidate, q } from "../../lib/data";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Segmented } from "../ui/primitives";
import { AdminSection, ErrorNote } from "./AdminPage";

function keepInUrl(kind: ProblemKind, system: string | null) {
  const params = new URLSearchParams({ kind });
  if (system !== null) params.set("system", system);
  history.replaceState(null, "", `?${params}`);
}

export function LibraryProblems() {
  const url = new URLSearchParams(location.search);
  const [kind, setKind] = useState(() => kindFrom(url.get("kind")));
  const [system, setSystem] = useState<string | null>(() => url.get("system"));
  const counts = useQuery(q.attentionCounts());
  const items = useQuery(q.gamesNeedingAttention(kind, system));
  const systems = useQuery(q.systems());

  const choose = (k: ProblemKind, s: string | null) => {
    setKind(k);
    setSystem(s);
    keepInUrl(k, s);
  };
  const { totals, systems: perSystem } = tally(counts.data ?? [], kind);
  const systemName = (id: string) =>
    id ? (systems.data?.find((s) => s.id === id)?.name ?? id) : "Folders no system uses";
  const about = KINDS.find((k) => k.value === kind);

  return (
    <AdminSection
      icon={<CircleAlert />}
      title="Problems"
      description="What the last scan found wrong with the library's files."
      actions={
        <Button variant="outline" onClick={() => invalidate(["admin", "attention"])}>
          <RefreshCw /> Refresh
        </Button>
      }
    >
      <div className="mt-4 overflow-x-auto">
        <Segmented
          label="Kind"
          value={kind}
          options={KINDS.map((k) => ({ value: k.value, label: `${k.label} (${totals[k.value]})` }))}
          onChange={(k) => choose(k, null)}
        />
      </div>
      <p className="mt-3 text-sm text-slate-400">{about?.help}</p>
      {perSystem.length > 0 && (
        <fieldset className="mt-3 flex flex-wrap gap-2">
          <legend className="sr-only">System</legend>
          {[{ system: null, count: totals[kind] }, ...perSystem].map((s) => (
            <button
              key={s.system ?? "all"}
              type="button"
              aria-pressed={system === s.system}
              onClick={() => choose(kind, s.system)}
              className={cn(
                "rounded-full border px-3 py-1 text-sm",
                system === s.system
                  ? "border-accent bg-accent text-white"
                  : "border-white/10 text-slate-300 hover:bg-white/5",
              )}
            >
              {s.system === null ? "All systems" : systemName(s.system)} · {s.count}
            </button>
          ))}
        </fieldset>
      )}
      <div className="mt-3">
        <ErrorNote error={counts.error ?? items.error} />
      </div>
      {items.data &&
        (items.data.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">Nothing here.</p>
        ) : (
          <ul aria-label="Files" className="mt-4 divide-y divide-white/5">
            {items.data.map((item) => (
              <li key={`${item.gameId ?? ""}${item.path}`} className="py-2">
                <p className="truncate font-semibold">{itemName(item)}</p>
                <p className="text-sm text-slate-400">
                  {item.system && `${systemName(item.system)} · `}
                  {detailText(kind, item)}
                </p>
                <p className="truncate font-mono text-xs text-slate-500">{item.path}</p>
              </li>
            ))}
          </ul>
        ))}
      {items.data && items.data.length >= 200 && (
        <p className="mt-2 text-sm text-slate-400">The first 200 are shown: narrow to a system to see others.</p>
      )}
    </AdminSection>
  );
}
