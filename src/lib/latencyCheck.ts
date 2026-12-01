// *Check latency* on the controllers page, as the Android app's (`LatencyCheck.kt`): how often a
// controller sends its state, timed from the reports' own timestamps (`Gamepad.timestamp`).
//
// Most of what a wireless controller adds is waiting for its next report, and only a moving
// stick or trigger reports on every one, so the check times a stick being moved. A browser only
// shows the newest report each time it is asked, so the page asks often (`POLL_MS`); a report
// newer than the last one asked about is counted once. What it cannot see is the controller's
// own processing and the radio's fixed delay: the numbers are rough.

import { CLIENT_NOUN } from "./clientNoun";

/** How long the check times, from the first report. */
export const CHECK_DURATION_MS = 3000;
/** How long to wait for the first report before giving up. */
export const CHECK_START_TIMEOUT_MS = 10_000;
/** How often the page asks the browser for the pad's newest report. */
export const POLL_MS = 1;
/** A longer gap is the stick resting, not the link. */
const PAUSE_MS = 100;
/** Fewer reports than this can't be told from noise. */
const MIN_REPORTS = 30;
/** A typical gap up to this is Good; up to `OK_MS` OK; more is Slow. */
const GOOD_MS = 10;
const OK_MS = 20;

export type Verdict = "good" | "ok" | "slow";

export interface LatencyResult {
  typicalMs: number;
  worstMs: number;
  reports: number;
  verdict: Verdict;
  summary: string;
  detail: string;
}

const SLOW_ADVICE = `A controller on a cable or with its own USB receiver, or a clear line of sight to this ${CLIENT_NOUN}, may help.`;

/** Shown while the check runs. */
export const CHECK_INSTRUCTION = "Move the left stick in circles (or squeeze a trigger)…";

/** Shown with every result, and while checking: what the numbers are, and aren't. */
export const CHECK_HELP = `Rough numbers. This times how often the controller sends its state to this ${CLIENT_NOUN}, which is most of the delay a wireless controller adds. It can't see the controller's processing or the radio's fixed delay, so two controllers with the same result can still differ. It needs an analog stick or trigger. Buttons and the D-pad only send when pressed or released, so they can't be timed.`;

/** A controller with no analog stick or trigger. */
export const CHECK_NO_ANALOG =
  "This controller has no analog stick or trigger, so it can't be checked: buttons and the D-pad only send when pressed or released.";

/** The check ran out with too little movement. */
export const CHECK_TOO_FEW = "Not enough movement to time. Keep moving the stick for the whole check, then try again.";

/** Report times fed in as they are seen; then `result()`. */
export class LatencyCheck {
  private times: number[] = [];

  /** When the first report arrived, or null before any. */
  get startedAt(): number | null {
    return this.times[0] ?? null;
  }

  /** A report stamped `at`; one already counted (the same timestamp asked about again) is skipped. */
  add(at: number) {
    if (this.times[this.times.length - 1] !== at) this.times.push(at);
  }

  /** True once the check has run its course from the first report. */
  done(now: number): boolean {
    const start = this.startedAt;
    return start !== null && now - start >= CHECK_DURATION_MS;
  }

  /** The timing, or null with too few reports to tell. A pause (a still stick) is not counted. */
  result(): LatencyResult | null {
    const sorted = [...this.times].sort((a, b) => a - b);
    let span = 0;
    const gaps: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const gap = sorted[i] - sorted[i - 1];
      if (gap > PAUSE_MS) continue;
      span += gap;
      gaps.push(gap);
    }
    if (gaps.length < MIN_REPORTS || span === 0) return null;
    gaps.sort((a, b) => a - b);
    const typicalMs = span / gaps.length;
    const worstMs = Math.round(gaps[Math.floor(((gaps.length - 1) * 95) / 100)]);
    const verdict: Verdict = typicalMs <= GOOD_MS ? "good" : typicalMs <= OK_MS ? "ok" : "slow";
    const ms = Math.max(1, Math.round(typicalMs));
    const summary =
      verdict === "good"
        ? `Good: a report about every ${ms} ms.`
        : verdict === "ok"
          ? `OK: a report about every ${ms} ms. Fine for most games.`
          : `Slow: a report only about every ${ms} ms. ${SLOW_ADVICE}`;
    const reports = gaps.length + 1;
    return { typicalMs, worstMs, reports, verdict, summary, detail: `Longest gap ${worstMs} ms · ${reports} reports.` };
  }
}

/** Whether a pad has something that reports on every change: a stick, or an analog trigger. */
export const hasAnalog = (pad: Pick<Gamepad, "axes">): boolean => pad.axes.length > 0;

/** The pulses Identify plays for a player (0-3): its player number. */
export const identifyPulses = (port: number): number => Math.max(0, Math.min(3, port)) + 1;

/** One rumble pulse, and the pause between two (the Android app's). */
export const RUMBLE_MS = 180;
export const RUMBLE_GAP_MS = 140;

/** What Identify says when a pad cannot rumble in this browser. */
export const identifyUnsupported = (controller: string): string =>
  `This browser doesn't support rumble features on ${controller}`;
