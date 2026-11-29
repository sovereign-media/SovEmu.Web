// The screen while a game starts (#243), the same in the Android and iOS apps (Player.kt's
// Splash): a darkened picture behind (the save being continued, the game, its box blurred, or the
// system's colour) under the GameOverlay, with the bar dead centre saying what the start is doing
// and a spinner bottom right, which a failure replaces with the alert. Continue / Start over,
// when asked, is centred in the bar's place. While the menu is over it (`covered`), only the
// picture is drawn: the menu brings the overlay.

import { CircleAlert, LoaderCircle, Play, RotateCcw } from "lucide-react";
import { useRef } from "react";
import type { LoadingBackground } from "../../lib/launch";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Progress } from "../ui/primitives";
import { GameOverlay } from "./GameOverlay";
import { usePadFocus } from "./usePadFocus";

/** What the start is doing: the bar's label, its detail, how far it has got, and whether it failed. */
export interface LoadingProgress {
  label: string;
  detail: string;
  percent: number;
  failed: boolean;
}

/** Continue from the auto save, or start over: asked in the bar's place before the game starts. */
export interface StartChoice {
  onContinue: () => void;
  onStartOver: () => void;
  /** Back while asked: leave, as nothing is running yet. */
  onBack: () => void;
}

type LoadingScreenProps = {
  title: string;
  rating: number | null;
  /** The system's full name, and the game's year. */
  system: string;
  year: string | null;
  /** The system's colour, for the plain background. */
  color: string;
  background: LoadingBackground | null;
  /** The bar; null before the first word from the server. */
  progress: LoadingProgress | null;
  /** Why the game could not start, when it failed before the server reported a phase. */
  error: string;
  /** `FCEUmm · 256×224 @ 60.10 fps`, once the emulator is up. */
  status: string;
  /** How to leave a start that is slow, stuck or failed. */
  hint: string;
  /** `Home network` or `Remote`, once the worker has checked the connection. */
  network: string | null;
  choice: StartChoice | null;
  /** The in-game menu is over it: the picture alone. */
  covered: boolean;
};

export function LoadingScreen({
  title,
  rating,
  system,
  year,
  color,
  background,
  progress,
  error,
  status,
  hint,
  network,
  choice,
  covered,
}: LoadingScreenProps) {
  const failed = progress?.failed || error !== "";
  const label = progress?.label ?? (error || `Starting ${title || "the game"}…`);
  return (
    <section className="absolute inset-0 overflow-hidden bg-surface">
      {background ? (
        <img
          src={background.url}
          alt=""
          className={cn(
            "absolute inset-0 size-full object-cover",
            background.pixelated && "pixelated",
            background.blurred && "scale-110 blur-2xl",
          )}
        />
      ) : (
        <div
          className="absolute inset-0"
          style={{ background: `linear-gradient(145deg, ${color}, color-mix(in srgb, ${color} 25%, black))` }}
        />
      )}
      {!covered && (
        <GameOverlay
          title={title}
          rating={rating}
          system={system}
          year={year}
          network={network}
          status={status}
          corner={
            failed ? (
              <CircleAlert className="size-10 shrink-0 text-red-300" aria-hidden />
            ) : (
              <LoaderCircle className="size-10 shrink-0 animate-spin text-white/80" aria-hidden />
            )
          }
        >
          {choice ? (
            <Choice choice={choice} />
          ) : (
            <div className="grid w-[35rem] max-w-full justify-items-center gap-3 text-center">
              {progress && (
                <Progress
                  value={progress.percent}
                  color="var(--color-accent)"
                  className="h-1.5 w-[25rem] max-w-full bg-white/15"
                  label={progress.label}
                />
              )}
              <p className={cn("text-xl font-semibold", failed ? "text-red-300" : "text-slate-100")} role="status">
                {label}
              </p>
              {progress?.detail && <p className="text-base text-slate-300 tabular-nums">{progress.detail}</p>}
              <p className="text-[13px] text-slate-400">{hint}</p>
            </div>
          )}
        </GameOverlay>
      )}
    </section>
  );
}

/** Continue (where the focus starts) and Start over, side by side; Back leaves. */
function Choice({ choice }: { choice: StartChoice }) {
  const row = useRef<HTMLDivElement>(null);
  usePadFocus(row, { enabled: true, onBack: choice.onBack });
  return (
    <div ref={row} className="flex gap-2">
      <Button size="lg" autoFocus onClick={choice.onContinue}>
        <Play className="fill-current" /> Continue
      </Button>
      <Button size="lg" variant="outline" onClick={choice.onStartOver}>
        <RotateCcw /> Start over
      </Button>
    </div>
  );
}
