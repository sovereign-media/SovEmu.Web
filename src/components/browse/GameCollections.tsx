// A game's place in this user's lists, on its panel: "Add to favourites" (or "Favourite", the
// heart filled) and "Collections", labelled as the Android app labels them, which opens a drawer
// of collections to put it in or take it out of, with a field to start a new one. An admin's
// drawer also has the shared collections, but for those set in the environment.

import { useQuery } from "@tanstack/react-query";
import { Check, FolderHeart, FolderPlus, Heart, ListPlus, X } from "lucide-react";
import { Dialog as RadixDialog } from "radix-ui";
import { type SubmitEvent, useMemo, useState } from "react";
import { ApiError, api, type Game } from "../../lib/api";
import { invalidate, q, queryClient } from "../../lib/data";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { inputClass } from "../ui/primitives";
import { useToast } from "../ui/toast";

interface CollectionChoice {
  id: number;
  name: string;
  shared: boolean;
}

type GameCollectionsProps = { game: Game; onFavourite: (favourite: boolean) => void };

export function GameCollections({ game, onFavourite }: GameCollectionsProps) {
  const toast = useToast();
  // Its collections are asked for when its panel opens (never for a whole list of games).
  const all = useQuery(q.collections());
  const ids = useQuery(q.collectionIds(game.id));
  const isAdmin = !!useQuery(q.viewer()).data?.user?.isAdmin;
  const choices: CollectionChoice[] | null = useMemo(
    () =>
      all.data && ids.data
        ? all.data
            .filter((c) => !c.shared || (isAdmin && !c.declared))
            .map(({ id, name, shared }) => ({ id, name, shared }))
        : null,
    [all.data, ids.data, isAdmin],
  );
  const collections = choices?.filter((c) => !c.shared) ?? null;
  const shared = choices?.filter((c) => c.shared) ?? [];
  const member = useMemo(() => new Set(ids.data ?? []), [ids.data]);
  /** How many of the menu's collections hold it (not the shared ones a viewer cannot change). */
  const inMenu = choices?.filter((c) => member.has(c.id)).length ?? 0;
  const idsKey = q.collectionIds(game.id).queryKey;
  /** Shows the game in or out of collections at once; the server's answer follows. */
  const setMember = (next: Set<number>) => queryClient.setQueryData(idsKey, [...next]);
  const [drawer, setDrawer] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleFavourite = async () => {
    const next = !game.favourite;
    onFavourite(next);
    try {
      await api.setFavourite(game.id, next);
      void invalidate(["home"], ["system", game.system]);
    } catch (e) {
      onFavourite(!next);
      toast(`Could not change favourites: ${(e as Error).message}`);
    }
  };

  const toggle = async (c: CollectionChoice) => {
    const now = !member.has(c.id);
    const next = new Set(member);
    if (now) next.add(c.id);
    else next.delete(c.id);
    setMember(next);
    try {
      await (c.shared ? api.setInSharedCollection : api.setInCollection)(c.id, game.id, now);
      void invalidate(["collections"], ["home"]);
      setError(null);
    } catch (e) {
      setMember(member);
      setError(`Could not change ${c.name}: ${(e as Error).message}`);
    }
  };

  const create = async (name: string) => {
    try {
      const made = await api.createCollection(name);
      await api.setInCollection(made.id, game.id, true);
      setMember(new Set(member).add(made.id));
      await invalidate(["collections"], ["home"]);
      setError(null);
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create the collection");
      return false;
    }
  };

  return (
    <>
      <Button
        variant="outline"
        // One name, pressed or not: the visible words change, as the Android app's do.
        aria-label="Favourite"
        aria-pressed={game.favourite}
        title={game.favourite ? "Remove from favourites" : undefined}
        onClick={toggleFavourite}
      >
        <Heart className={cn(game.favourite && "text-red-300")} />
        {game.favourite ? "Favourite" : "Add to favourites"}
      </Button>
      <Button variant="outline" aria-haspopup="dialog" onClick={() => setDrawer(true)}>
        <ListPlus /> Collections
        {inMenu > 0 && <span className="text-xs text-slate-400 tabular-nums">{inMenu}</span>}
      </Button>
      <CollectionsDrawer
        open={drawer}
        onClose={() => {
          setDrawer(false);
          setError(null);
        }}
        title={game.title}
        collections={collections}
        shared={shared}
        member={member}
        error={error ?? (all.error ?? ids.error)?.message ?? null}
        onToggle={(c) => void toggle(c)}
        onCreate={create}
      />
    </>
  );
}

type CollectionsDrawerProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  collections: CollectionChoice[] | null;
  shared: CollectionChoice[];
  member: Set<number>;
  error: string | null;
  onToggle: (c: CollectionChoice) => void;
  /** Makes a collection with the game in it; resolves false if that failed. */
  onCreate: (name: string) => Promise<boolean>;
};

/** A game's collections in a drawer from the right, as the Android app's: each collection a
 *  toggle that puts the game in it or takes it out, and a field to start a new one with it. */
function CollectionsDrawer({
  open,
  onClose,
  title,
  collections,
  shared,
  member,
  error,
  onToggle,
  onCreate,
}: CollectionsDrawerProps) {
  const [name, setName] = useState("");
  const submit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const wanted = name.trim();
    if (!wanted) return;
    setName("");
    if (!(await onCreate(wanted))) setName(wanted);
  };
  return (
    <RadixDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay
          data-over-panel
          className="fixed inset-0 z-[60] bg-black/60 motion-safe:data-[state=open]:animate-fade-in"
        />
        <RadixDialog.Content
          data-over-panel
          aria-describedby={undefined}
          // Escape closes the drawer only, not the game's panel under it.
          onEscapeKeyDown={(e) => e.stopPropagation()}
          className="fixed inset-y-0 right-0 z-[61] flex w-[min(24rem,100vw)] flex-col border-l border-white/10 bg-surface/[0.97] shadow-2xl outline-none motion-safe:data-[state=open]:animate-slide-in-right"
        >
          <div className="flex items-center gap-3 px-5 pt-5 pb-4">
            <FolderHeart className="size-5" />
            <RadixDialog.Title className="flex-1 text-lg font-semibold text-white">Collections</RadixDialog.Title>
            <RadixDialog.Close
              aria-label="Close"
              className="grid size-9 cursor-pointer place-items-center rounded-full text-slate-400 hover:bg-white/10"
            >
              <X className="size-5" />
            </RadixDialog.Close>
          </div>
          <div className="mx-5 h-px bg-white/10" />
          <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto p-5">
            <p className="text-sm text-slate-300">{title}</p>
            {collections === null && !error ? (
              <p role="status" className="text-sm text-slate-500">
                Loading…
              </p>
            ) : !collections?.length ? (
              <p className="text-sm text-slate-500">No collections yet: name one below to start it with this game.</p>
            ) : (
              <div className="grid gap-2">
                {collections.map((c, i) => (
                  <Toggle key={c.id} c={c} on={member.has(c.id)} onToggle={onToggle} first={i === 0} />
                ))}
              </div>
            )}
            {shared.length > 0 && (
              <div className="grid gap-2">
                <Eyebrow>Shared with everyone</Eyebrow>
                {shared.map((c) => (
                  <Toggle key={c.id} c={c} on={member.has(c.id)} onToggle={onToggle} />
                ))}
              </div>
            )}
            <form onSubmit={(e) => void submit(e)} className="grid justify-items-start gap-2">
              <Eyebrow>New collection</Eyebrow>
              <input
                aria-label="Name"
                placeholder="Name"
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 64))}
                autoFocus={collections?.length === 0}
                className={cn(inputClass, "w-full")}
              />
              <Button type="submit" variant="outline" disabled={!name.trim()}>
                <FolderPlus /> Create
              </Button>
            </form>
            {error && (
              <p role="alert" className="text-sm text-red-300">
                {error}
              </p>
            )}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

type EyebrowProps = { children: string };

function Eyebrow({ children }: EyebrowProps) {
  return <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase">{children}</p>;
}

type ToggleProps = { c: CollectionChoice; on: boolean; onToggle: (c: CollectionChoice) => void; first?: boolean };

/** A collection as a pill that is lit while the game is in it. */
function Toggle({ c, on, onToggle, first }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      autoFocus={first}
      onClick={() => onToggle(c)}
      className={cn(
        "flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-white/70",
        on ? "border-accent bg-accent/25 text-white" : "border-edge text-slate-200 hover:bg-white/10",
      )}
    >
      <span className="min-w-0 flex-1 truncate">{c.name}</span>
      {on && <Check className="size-4 shrink-0" />}
    </button>
  );
}
