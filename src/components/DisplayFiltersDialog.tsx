// The account menu's Display filters, as the Android app draws them: every system with games (and
// any with a filter of its own, whose games may come back), each with the filter its games are
// drawn through (docs/DISPLAY_FILTERS.md). Choosing one opens the six, the current one checked;
// a pick keeps it on the server, for every client the user signs in to, and comes back to the
// list on that system.
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, ChevronLeft } from "lucide-react";
import { useState } from "react";
import { api, type SystemSummary } from "../lib/api";
import { q, queryClient } from "../lib/data";
import { displayFilterSystems, FILTERS, type FilterMode, filterLabel, systemFilter, withFilter } from "../lib/filter";
import { cn } from "./ui/cn";
import { Dialog } from "./ui/primitives";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  systems: SystemSummary[];
};

const ROW =
  "flex w-full min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left outline-none hover:bg-white/10 focus-visible:bg-accent/45";

export function DisplayFiltersDialog({ open, onOpenChange, systems }: Props) {
  const filters = useQuery({ ...q.displayFilters(), enabled: open });
  const [chosen, setChosen] = useState<string | null>(null);
  const choose = useMutation({
    mutationFn: ({ system, mode }: { system: string; mode: FilterMode }) => api.setDisplayFilter(system, mode),
    onSuccess: (_, { system, mode }) =>
      queryClient.setQueryData(q.displayFilters().queryKey, (list) => withFilter(list ?? [], system, mode)),
  });
  const list = filters.data ?? [];
  const shown = displayFilterSystems(systems, list);
  const system = shown.find((s) => s.id === chosen) ?? null;
  const close = (o: boolean) => {
    if (!o) setChosen(null);
    onOpenChange(o);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={system?.name ?? "Display filters"}
      description={
        system
          ? "How its games are drawn, on every TV, phone or browser you sign in to."
          : "How each system's games are drawn, on every TV, phone or browser you sign in to."
      }
      className="w-[35rem]"
      contentProps={{
        // Escape on a system's six goes back to the list, as Back does on Android.
        onEscapeKeyDown: (e) => {
          if (system) {
            e.preventDefault();
            setChosen(null);
          }
        },
      }}
    >
      {filters.isError ? (
        <p role="alert" className="px-3 py-2 text-sm text-red-300">
          Could not load your filters: {filters.error.message}
        </p>
      ) : system ? (
        <div className="grid gap-0.5">
          {FILTERS.map(({ mode, label }) => {
            const current = systemFilter(list, system.id) === mode;
            return (
              <button
                key={mode}
                type="button"
                autoFocus={current}
                disabled={choose.isPending}
                onClick={() => choose.mutate({ system: system.id, mode }, { onSuccess: () => setChosen(null) })}
                aria-current={current ? "true" : undefined}
                className={ROW}
              >
                <span className="flex-1 text-base text-white">{label}</span>
                {current && <Check className="size-[18px] text-slate-200" />}
              </button>
            );
          })}
          <button type="button" onClick={() => setChosen(null)} className={cn(ROW, "text-slate-400")}>
            <ChevronLeft className="size-[18px]" /> Back
          </button>
        </div>
      ) : !shown.length ? (
        <p role="status" className="px-3 py-2 text-sm text-slate-400">
          {filters.data ? "No games yet." : "Loading…"}
        </p>
      ) : (
        <ul className="grid max-h-[440px] gap-0.5 overflow-y-auto">
          {shown.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => setChosen(s.id)} className={ROW}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base text-white">{s.name}</span>
                  <span className="block text-xs text-slate-400">{filterLabel(systemFilter(list, s.id))}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {choose.isError && (
        <p role="alert" className="px-3 pt-2 text-sm text-red-300">
          Not saved: {choose.error.message}
        </p>
      )}
    </Dialog>
  );
}
