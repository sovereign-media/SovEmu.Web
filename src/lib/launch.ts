// The loading bar while a game starts (SovEmu's docs/GAMEPLAY.md, "The loading bar"). The server
// works it out: before the game is ready it comes with each start status, after the client
// connects in the worker's `loading` messages. Only the stretch between, this client reaching the
// game, is the client's own. The bar is shown as it comes, and never moves backwards.

import type { Enum } from "./gql";
import type { Loading } from "./protocol";

type StartPhase = Enum<"StartPhase">;

export type { StartPhase };

/** What the server says about a start (`beginSession`, then the `startProgress` query). */
export interface StartStatus {
  phase: StartPhase;
  /** The bar, as the server works it out: 0 to 1 along the whole start (0 once failed). */
  fraction: number;
  label: string;
  /** The megabytes read, the seconds waited, or why the start failed. */
  detail: string;
  error?: string | null;
}

/** How often a start is asked how far it has got. */
export const START_POLL_MS = 250;
/** How long a start is polled without any answer before it is given up (the server forgets a start a minute after it ends). */
export const START_NO_ANSWER_MS = 60_000;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A start's status, with the session once ready. */
export type StartAnswer = StartStatus & { session?: unknown };

/** How {@link followStart} reaches the server, and what it tells its caller. */
export interface FollowStart<T extends StartAnswer> {
  /** `beginSession`: starts the game, answering with its first status. */
  begin: () => Promise<T>;
  /** `startProgress`: how far the start has got. */
  progress: () => Promise<T>;
  /** Every status on the way, for the loading bar (and the first for the ICE servers). */
  onStatus: (status: T) => void;
  /** Whether a request failed without the server answering it (`unanswered` in graphql.ts). */
  unanswered: (e: unknown) => boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/**
 * Follows a start to its end (SovEmu's docs/GAMEPLAY.md, "Starting a game"): `begin` starts it,
 * then `progress` is asked every {@link START_POLL_MS} until the start is `READY`, resolving
 * with its session, or over, rejecting. A request with no answer is asked again, for up to
 * {@link START_NO_ANSWER_MS} without one; a `beginSession` whose answer was lost is followed
 * the same way (and `NOT_FOUND` then means it never began). An error the server answered ends
 * the start, as do `FAILED` and `READY` without a session (another start replaced the game). A
 * caller that no longer wants the game lets this run on and stops the session it resolves with.
 */
export async function followStart<T extends StartAnswer>(f: FollowStart<T>): Promise<NonNullable<T["session"]>> {
  const sleep = f.sleep ?? wait;
  const now = f.now ?? (() => performance.now());
  let answeredAt = now();
  const ask = async (request: () => Promise<T>): Promise<T | null> => {
    try {
      const status = await request();
      answeredAt = now();
      return status;
    } catch (e) {
      if (!f.unanswered(e) || now() - answeredAt >= START_NO_ANSWER_MS) throw e;
      return null;
    }
  };
  let status = await ask(f.begin);
  for (;;) {
    if (status) {
      f.onStatus(status);
      if (status.phase === "FAILED") throw new Error(status.error || "the game did not start");
      if (status.phase === "READY") {
        if (status.session) return status.session as NonNullable<T["session"]>;
        throw new Error("another start replaced this game");
      }
    }
    await sleep(START_POLL_MS);
    status = await ask(f.progress);
  }
}

export interface LaunchView {
  label: string;
  /** Megabytes and seconds, or the error. */
  detail: string;
  /** 0..1 along the whole start. */
  fraction: number;
}

/** The bar before the game is ready: the server's, as it is (a failed start's at 0, with why). */
export function startView(s: StartStatus): LaunchView {
  return { label: s.label, detail: s.detail, fraction: s.fraction };
}

/** After this long without a picture the wait says how to get out of it. */
const NO_PICTURE_HINT_MS = 20_000;

/**
 * The client's own stretch (the spec's "connecting"): the game is ready and this client is
 * reaching it (ICE, then DTLS), until the worker's first `loading`. The bar eases from 0.85
 * towards 0.88, most of the way in 3 s, never arriving.
 */
const CONNECTING = { from: 0.85, to: 0.88, easeMs: 3000 };

/** Connecting, or Reconnecting when replacing a connection; after 3 s, the seconds waited. */
export function describeConnecting(waitedMs: number, attempt = 0): LaunchView {
  const seconds = Math.floor(waitedMs / 1000);
  const within = 1 - Math.exp(-Math.max(0, waitedMs) / CONNECTING.easeMs);
  return {
    label: attempt > 0 ? "Reconnecting" : "Connecting",
    detail: seconds >= 3 ? `${seconds} s` : "",
    fraction: CONNECTING.from + (CONNECTING.to - CONNECTING.from) * within,
  };
}

/**
 * The worker's bar once connected (`loading`), as it comes. A long wait for the first picture
 * (`waitedMs` since this connection began) adds this client's hint of how to get out of it,
 * which the spec allows.
 */
export function describeLoading(loading: Loading, waitedMs: number): LaunchView {
  const hint = waitedMs >= NO_PICTURE_HINT_MS && loading.stage !== "checking";
  return {
    label: loading.label,
    detail: [loading.detail, hint ? "still no picture: Escape opens the menu" : ""].filter(Boolean).join(" · "),
    fraction: loading.fraction,
  };
}

/**
 * Reconnecting (#302): a connection that fails, or stays disconnected past
 * {@link DISCONNECTED_GRACE_MS}, or never connects within {@link CONNECT_TIMEOUT_MS}, is offered
 * again to the same session, which takes the new client in place of the old. After
 * {@link RECONNECT_ATTEMPTS} in a row the start has failed: {@link describeConnectionFailed}.
 */
export const RECONNECT_ATTEMPTS = 3;
export const DISCONNECTED_GRACE_MS = 5000;
export const CONNECT_TIMEOUT_MS = 15_000;

/**
 * A connection that stayed up this long earns its reconnects back (#365): the attempts are for
 * a connection that cannot be made, not a count of every Wi-Fi drop in an evening's play.
 */
export const RECONNECT_REFILL_MS = 30_000;

/**
 * The reconnects used so far, as the next is made: none once the connection that dropped had
 * been up for {@link RECONNECT_REFILL_MS}. `connectedForMs` is null when it never connected.
 */
export function reconnectsUsed(used: number, connectedForMs: number | null): number {
  return connectedForMs != null && connectedForMs >= RECONNECT_REFILL_MS ? 0 : used;
}

/** The loading screen once reconnecting has given up. */
export function describeConnectionFailed(): LaunchView {
  return {
    label: "Could not connect to the game",
    detail: "The server's game ports may be unreachable from here",
    fraction: 0,
  };
}

/** The loading screen's background: a picture, and how it is drawn. */
export interface LoadingBackground {
  url: string;
  /** A save's screenshot, at the console's own resolution: drawn with sharp pixels. */
  pixelated: boolean;
  /** Box art, which is not a picture of the game being played: blurred into a backdrop. */
  blurred: boolean;
}

/**
 * What the loading screen shows behind the start (#243), first found of: the screenshot of the
 * save being continued, the game's own screenshot, its box art (blurred). Null leaves the
 * system's colour.
 */
export function loadingBackground(
  saveShot: string | null | undefined,
  image: string | null | undefined,
  boxArt: string | null | undefined,
): LoadingBackground | null {
  if (saveShot) return { url: saveShot, pixelated: true, blurred: false };
  if (image) return { url: image, pixelated: false, blurred: false };
  if (boxArt) return { url: boxArt, pixelated: false, blurred: true };
  return null;
}

/** Keeps a bar from ever moving backwards (a phase can report less than the one before). */
export class ForwardOnly {
  private max = 0;
  next(fraction: number): number {
    this.max = Math.max(this.max, Math.min(1, Math.max(0, fraction)));
    return this.max;
  }
}

/** An id for following one start (letters, digits and dashes, as the server requires). */
export function newStartId(): string {
  return crypto.randomUUID();
}
