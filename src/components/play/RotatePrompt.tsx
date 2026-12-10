// Over the game on a phone held upright, where the browser would not turn it (lib/landscape.ts):
// a card asking for the phone to be turned on its side, as the Android app plays. "Turn for me"
// tries the lock again from this tap (Chrome on Android); "Play upright" keeps the phone as it is
// for the rest of this game.

import { RotateCw, Smartphone } from "lucide-react";
import { holdLandscape, pageLandscape } from "../../lib/landscape";
import { Button } from "../ui/button";

type RotatePromptProps = { onDismiss: () => void };

export function RotatePrompt({ onDismiss }: RotatePromptProps) {
  const canLock = typeof screen !== "undefined" && "lock" in (screen.orientation ?? {});
  return (
    <div className="absolute inset-0 z-30 grid place-items-center bg-black/70 p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rotate-title"
        aria-describedby="rotate-text"
        className="grid w-full max-w-xs justify-items-center gap-4 rounded-2xl border border-edge bg-panel p-6 text-center"
      >
        <div aria-hidden className="relative grid size-20 place-items-center">
          <Smartphone className="size-12 rotate-90 text-slate-200" />
          <RotateCw className="absolute top-0 right-0 size-6 text-accent" />
        </div>
        <h2 id="rotate-title" className="text-lg font-bold">
          Turn your phone sideways
        </h2>
        <p id="rotate-text" className="text-sm text-slate-400">
          Games are played with the phone on its side.
        </p>
        <div className="grid w-full gap-2">
          {canLock && (
            <Button size="lg" onClick={() => void holdLandscape(pageLandscape())}>
              <RotateCw /> Turn for me
            </Button>
          )}
          <Button size="lg" variant="outline" onClick={onDismiss}>
            Play upright
          </Button>
        </div>
      </div>
    </div>
  );
}
