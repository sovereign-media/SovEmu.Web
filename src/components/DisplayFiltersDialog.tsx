// The account menu's Display filters: every system with games and the filter its games are drawn
// through (docs/DISPLAY_FILTERS.md), the same choice the in-game menu makes, kept on the server
// for every client the user signs in to.
import { useMutation, useQuery } from "@tanstack/react-query";
import { api, type SystemSummary } from "../lib/api";
import { q, queryClient } from "../lib/data";
import { FILTERS, type FilterMode, filterLabel, systemFilter, withFilter } from "../lib/filter";
import { Dialog, Select } from "./ui/primitives";
import { useToast } from "./ui/toast";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  systems: SystemSummary[];
};

const OPTIONS = FILTERS.map(({ mode, label }) => ({ value: mode, label }));

export function DisplayFiltersDialog({ open, onOpenChange, systems }: Props) {
  const toast = useToast();
  const filters = useQuery({ ...q.displayFilters(), enabled: open });
  const choose = useMutation({
    mutationFn: ({ system, mode }: { system: SystemSummary; mode: FilterMode }) =>
      api.setDisplayFilter(system.id, mode),
    onSuccess: (_, { system, mode }) => {
      queryClient.setQueryData(q.displayFilters().queryKey, (list) => withFilter(list ?? [], system.id, mode));
      toast(`${system.short}: ${filterLabel(mode)}`);
    },
    onError: (e) => toast(`Could not keep the filter: ${e.message}`),
  });
  const shown = systems.filter((s) => s.gameCount > 0).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Display filters"
      description="How each system's games are drawn, on every screen you play on. The in-game menu changes them too."
    >
      {filters.isError ? (
        <p className="text-sm text-red-300">Could not load your filters: {filters.error.message}</p>
      ) : (
        <ul className="max-h-[60dvh] divide-y divide-white/5 overflow-y-auto">
          {shown.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1 truncate text-sm">{s.name}</span>
              <Select
                label={`Display filter for ${s.name}`}
                value={systemFilter(filters.data ?? [], s.id)}
                options={OPTIONS}
                disabled={!filters.data || choose.isPending}
                onChange={(mode) => choose.mutate({ system: s, mode: mode as FilterMode })}
                className="w-40"
              />
            </li>
          ))}
          {!shown.length && <li className="py-2 text-sm text-slate-400">No games yet.</li>}
        </ul>
      )}
    </Dialog>
  );
}
