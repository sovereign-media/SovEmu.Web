// A game on a phone is played on its side, as the Android app turns it (LandscapeWhilePlaying). A
// page may lock the screen's orientation only while it is full screen, and only from a tap: the
// Play that starts a game asks for both (`holdLandscape`), and leaving the player lets go of them
// (`releaseLandscape`). Where the browser will not (Safari on an iPhone, which has neither), the
// player asks the player to turn the phone instead (RotatePrompt).

type Matches = (query: string) => boolean;

/** What the lock needs from the page, so it can be tested without one. */
export type LandscapeEnv = {
  matches: Matches;
  /** The screen's shorter side, in CSS pixels. */
  shortSide: number;
  root: { requestFullscreen?: (options?: FullscreenOptions) => Promise<void> };
  doc: { fullscreenElement: Element | null; exitFullscreen?: () => Promise<void> };
  orientation: { lock?: (o: "landscape") => Promise<void>; unlock?: () => void } | undefined;
};

/** A phone: a touch screen with no mouse, under 600 px on its shorter side (a tablet's is more). */
export function isPhone({ matches, shortSide }: Pick<LandscapeEnv, "matches" | "shortSide">): boolean {
  return matches("(any-pointer: coarse)") && !matches("(any-pointer: fine)") && shortSide < 600;
}

// Whether this page entered full screen for a game, so leaving lets go of only what it took.
let entered = false;

/**
 * Full screen and turned on its side, on a phone; true once the orientation is locked. Call it
 * from a tap (Play), as the browser requires. A refusal is not an error: false, and the player
 * asks for the phone to be turned instead.
 */
export async function holdLandscape(env: LandscapeEnv): Promise<boolean> {
  if (!isPhone(env) || !env.orientation?.lock) return false;
  try {
    if (!env.doc.fullscreenElement && env.root.requestFullscreen) {
      await env.root.requestFullscreen({ navigationUI: "hide" });
      entered = true;
    }
    await env.orientation.lock("landscape");
    return true;
  } catch {
    return false;
  }
}

/** Lets go of the lock, and of full screen if `holdLandscape` entered it. */
export function releaseLandscape(env: Pick<LandscapeEnv, "doc" | "orientation">) {
  try {
    env.orientation?.unlock?.();
  } catch {
    // Not locked: nothing to undo.
  }
  if (entered && env.doc.fullscreenElement) void env.doc.exitFullscreen?.().catch(() => {});
  entered = false;
}

/** The page's own: the browser's screen, document and media queries. */
export function pageLandscape(): LandscapeEnv {
  return {
    matches: (q) => matchMedia(q).matches,
    shortSide: Math.min(screen.width, screen.height),
    root: document.documentElement,
    doc: document,
    orientation: screen.orientation as LandscapeEnv["orientation"],
  };
}
