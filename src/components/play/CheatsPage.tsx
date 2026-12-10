// The in-game menu's Cheats page, as the Android app's (Cheats.kt): each of this user's cheats
// for the game turns on or off with A, with a delete button beside it, and a form below adds one
// (a code and an optional name). A running session applies every change at once; what goes
// wrong is said on the page, not in a toast.

import { useQuery } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { type SubmitEvent, useState } from "react";
import { api, type Cheat } from "../../lib/api";
import { invalidate, q } from "../../lib/data";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { inputClass } from "../ui/primitives";

type CheatsPageProps = { gameId: number };

export function CheatsPage({ gameId }: CheatsPageProps) {
  const cheats = useQuery(q.cheats(gameId));
  const [message, setMessage] = useState<string | null>(null);
  const changed = () => invalidate(["game", gameId, "cheats"]);
  const attempt = async (what: string, run: () => Promise<unknown>) => {
    setMessage(null);
    try {
      await run();
      await changed();
    } catch (e) {
      setMessage(`${what}: ${(e as Error).message}`);
    }
  };
  const add = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const code = String(data.get("code")).trim();
    if (!code) return;
    void attempt("Could not add", () => api.addCheat(gameId, code, String(data.get("name")).trim()));
    form.reset();
  };
  const list = cheats.data;

  return (
    <div className="grid max-h-[520px] gap-1 overflow-y-auto">
      {cheats.isPending && (
        <p role="status" className="p-3 text-sm text-slate-400">
          Loading cheats…
        </p>
      )}
      {list?.length === 0 && <p className="p-3 text-sm text-slate-400">No cheats for this game yet. Add one below.</p>}
      {list?.map((c, i) => (
        <CheatRow
          key={c.id}
          cheat={c}
          first={i === 0}
          onToggle={() => void attempt("Could not change", () => api.setCheat(gameId, c.id, !c.enabled))}
          onDelete={() => void attempt("Could not remove", () => api.deleteCheat(gameId, c.id))}
        />
      ))}
      <div className="my-1.5 h-px bg-edge" />
      <form onSubmit={add} className="grid gap-2">
        <span className="px-2 text-xs font-semibold tracking-[0.1em] text-slate-500 uppercase">Add a cheat</span>
        <input
          name="code"
          required
          autoComplete="off"
          spellCheck={false}
          aria-label="Code (Game Genie, Action Replay, raw)"
          placeholder="Code (Game Genie, Action Replay, raw)"
          className={cn(inputClass, "font-mono")}
        />
        <input
          name="name"
          autoComplete="off"
          aria-label="Name (optional)"
          placeholder="Name (optional)"
          className={inputClass}
        />
        <Button type="submit" className="mt-1 w-full" data-first={!list?.length || undefined}>
          <Check /> Add cheat
        </Button>
      </form>
      {message && (
        <p role="alert" className="p-2 text-[13px] text-red-300">
          {message}
        </p>
      )}
    </div>
  );
}

type CheatRowProps = { cheat: Cheat; first: boolean; onToggle: () => void; onDelete: () => void };

/** A cheat: its name (or code), the code, and an on/off switch; A toggles it. */
function CheatRow({ cheat, first, onToggle, onDelete }: CheatRowProps) {
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        role="switch"
        aria-checked={cheat.enabled}
        data-first={first || undefined}
        onClick={onToggle}
        className="flex h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[10px] px-3 text-left outline-none hover:bg-white/5 focus-visible:bg-accent/45"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{cheat.description || cheat.code}</span>
          {cheat.description && <span className="block truncate font-mono text-xs text-slate-400">{cheat.code}</span>}
        </span>
        <span
          aria-hidden
          className={cn(
            "flex h-6 w-11 shrink-0 items-center rounded-full p-[3px]",
            cheat.enabled ? "justify-end bg-accent" : "justify-start bg-white/15",
          )}
        >
          <span className="size-[18px] rounded-full bg-white" />
        </span>
      </button>
      <button
        type="button"
        aria-label={`Delete ${cheat.description || cheat.code}`}
        onClick={onDelete}
        className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-white/[0.06] text-slate-400 outline-none hover:text-white focus-visible:bg-red-500/35 focus-visible:text-white"
      >
        <X className="size-[18px]" />
      </button>
    </div>
  );
}
