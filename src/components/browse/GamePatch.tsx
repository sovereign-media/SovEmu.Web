// A game's soft patch, on its panel: which patch it plays with (a translation, a fix, a hack;
// applied as it loads, never on disk), or the original. Shown only for a game that has patches.
// One button, as on Android: each press steps to the next (original, then each patch, round).
// A patched game keeps its own saves, so changing it changes the saves listed.

import { useQuery } from "@tanstack/react-query";
import { FileDiff } from "lucide-react";
import { api, type Game, type Patch } from "../../lib/api";
import { invalidate, q } from "../../lib/data";
import { nextPatch } from "../../lib/patches";
import { Button } from "../ui/button";
import { useToast } from "../ui/toast";

type GamePatchProps = { game: Game; onPatch: (name: string | null) => void };

export function GamePatch({ game, onPatch }: GamePatchProps) {
  const toast = useToast();
  const patches: Patch[] = useQuery(q.patches(game.id)).data ?? [];

  if (patches.length === 0) return null;

  const step = async () => {
    const patch = nextPatch(patches, game.patch);
    const before = game.patch;
    onPatch(patch?.name ?? null);
    try {
      await api.setPatch(game.id, patch?.id ?? null);
      // A patched game's saves are its own; the list shows the patch.
      void invalidate(["game", game.id], ["system", game.system]);
    } catch (e) {
      onPatch(before);
      toast(`Could not change the patch: ${(e as Error).message}`);
    }
  };

  return (
    <Button variant="outline" size="md" className="justify-self-start" onClick={() => void step()}>
      <FileDiff /> Patch: {game.patch ?? "Original"}
    </Button>
  );
}
