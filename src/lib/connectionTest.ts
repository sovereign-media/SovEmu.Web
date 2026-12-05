// The connection test (SovEmu#395, SovEmu's docs/GAMEPLAY.md section 9): from this browser to a
// game port, over the path a game's stream takes, with no game. The Android and Apple TV apps
// run the same test and word it the same way.
//
// The offer is a game's: a receive-only video track, which the worker pads to measure the link,
// and the `control` channel, which carries the check as `link` and the server's verdict as
// `test_result`. A third channel is echoed: unordered with no retransmits, as a game's input is,
// so a ping that is lost stays lost, and the round trip and jitter are timed on it. How the
// browser is connected is the worker's to say (`link`), never this browser's candidate stats.

import { networkLabel, pathLabel, rateLabel, transportLabel } from "./link";
import { median } from "./numbers";
import { CONTROL_CHANNEL, decodeControl, type Link, type TestResult } from "./protocol";
import { iceGathered } from "./session";

export interface TestReport {
  /** The check as the worker last reported it; null from a worker that sends none. */
  link: Link | null;
  /** The server's verdict; null from a worker that gives none. */
  verdict: TestResult | null;
  /** The round trip (median of the pings that came back) and the jitter, ms. */
  rttMs: number;
  jitterMs: number;
  sent: number;
  lost: number;
}

export type ConnectionResult =
  | { ok: true; report: TestReport }
  /** `answer`: the server did not answer; `connect`: no route to the port; `echo`: none came back. */
  | { ok: false; stage: "answer" | "connect" | "echo"; reason: string };

/** How a test is getting on: connecting, then measuring (with the check's reports as they come). */
export interface TestProgress {
  phase: "connecting" | "measuring";
  link: Link | null;
}

/** The pings' round trips: sent and received by sequence number, on one clock (ms). */
export class PingMeter {
  private sentAt = new Map<number, number>();
  private rtts: number[] = [];

  /** The sequence number of the next ping, sent `at`. */
  send(at: number): number {
    const seq = this.sentAt.size;
    this.sentAt.set(seq, at);
    return seq;
  }

  /** A ping came back `at`. One that is not ours, or already back, is ignored. */
  received(text: string, at: number): void {
    const seq = Number(text);
    const sent = this.sentAt.get(seq);
    if (sent === undefined || Number.isNaN(sent) || at - sent > ECHO_WAIT_MS) return;
    this.sentAt.set(seq, Number.NaN);
    this.rtts.push(at - sent);
  }

  get sent(): number {
    return this.sentAt.size;
  }

  get back(): number {
    return this.rtts.length;
  }

  /** Whether every ping sent before `now` less the echo wait has come back or been given up. */
  settled(now: number): boolean {
    for (const at of this.sentAt.values()) if (!Number.isNaN(at) && now - at < ECHO_WAIT_MS) return false;
    return true;
  }

  summary(): Pick<TestReport, "rttMs" | "jitterMs" | "sent" | "lost"> {
    return { rttMs: median(this.rtts), jitterMs: jitter(this.rtts), sent: this.sent, lost: this.sent - this.back };
  }
}

/** The mean difference between consecutive round trips, in the order they were taken (RFC 3550's). */
export function jitter(rtts: number[]): number {
  if (rtts.length < 2) return Number.NaN;
  let sum = 0;
  for (let i = 1; i < rtts.length; i++) sum += Math.abs(rtts[i] - rtts[i - 1]);
  return sum / (rtts.length - 1);
}

/** A round trip or jitter: one decimal under 10 ms, whole from 10. */
const ms = (x: number) => (Number.isFinite(x) ? `${x < 10 ? x.toFixed(1) : Math.round(x)} ms` : "–");

/** The rows a result shows, in order: the speed, the round trip, then where the link goes. */
export function reportRows(report: TestReport): [string, string][] {
  const link = report.link;
  const measured = link?.state === "done" && link.estimateKbps > 0;
  const rows: [string, string][] = [
    ["Speed", measured && link ? rateLabel(link.estimateKbps) : "Not measured"],
    ["Round trip", ms(report.rttMs)],
    ["Jitter", ms(report.jitterMs)],
    ["Pings lost", `${report.lost} of ${report.sent}`],
  ];
  const path = link?.path ?? "";
  const network = networkLabel(path);
  if (network) rows.push(["Network", network]);
  if (path) rows.push(["TURN server", path.startsWith("relay") ? "Yes" : "No"]);
  const transport = transportLabel(path);
  if (transport) rows.push(["Transport", transport]);
  const pair = pathLabel(link);
  if (pair) rows.push(["Path", pair]);
  return rows;
}

type Stat = { id: string; type: string; [key: string]: unknown };

/**
 * The candidate pair in use, and its two ends: the transport's selected pair where the browser
 * names one, else the nominated pair that succeeded. (The stats overlay reads the round trip
 * from it.)
 */
export function selectedPair(stats: Iterable<Stat>): { pair: Stat; local?: Stat; remote?: Stat } | null {
  const byId = new Map<string, Stat>();
  for (const s of stats) byId.set(s.id, s);
  const all = [...byId.values()];
  const chosenId = all.find((s) => s.type === "transport" && s.selectedCandidatePairId)?.selectedCandidatePairId;
  const pair =
    (typeof chosenId === "string" ? byId.get(chosenId) : undefined) ??
    all.find((s) => s.type === "candidate-pair" && s.nominated && s.state === "succeeded");
  if (!pair) return null;
  return {
    pair,
    local: byId.get(pair.localCandidateId as string),
    remote: byId.get(pair.remoteCandidateId as string),
  };
}

/** The address and port the server's answer offers (its first candidate), if it has one. */
export function answerAddress(sdp: string): string | null {
  for (const line of sdp.split(/\r?\n/)) {
    // a=candidate:<foundation> <component> <protocol> <priority> <address> <port> typ <type>
    const parts = line.startsWith("a=candidate:") ? line.split(" ") : [];
    if (parts.length >= 6) return parts[4].includes(":") ? `[${parts[4]}]:${parts[5]}` : `${parts[4]}:${parts[5]}`;
  }
  return null;
}

export interface TestOptions {
  iceServers: RTCIceServer[];
  /** Sends the offer (SDP) to the server and returns its answer (SDP). */
  answer: (sdp: string) => Promise<string>;
  onProgress?: (progress: TestProgress) => void;
  /** Aborting stops the test and closes its connection; the result is then not reported. */
  signal?: AbortSignal;
  connectMs?: number;
}

const PING_EVERY_MS = 100;
/** The fewest pings the round trip is timed on. */
const MIN_PINGS = 10;
/** How long a ping gets to come back before it counts as lost. */
const ECHO_WAIT_MS = 2000;
/** After connecting, how long the server's verdict may take (its check runs for at most 10 s). */
const VERDICT_WAIT_MS = 15_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs the test once, and closes its connection however it ends. */
export async function runConnectionTest({
  iceServers,
  answer,
  onProgress,
  signal,
  connectMs = 15_000,
}: TestOptions): Promise<ConnectionResult> {
  const pc = new RTCPeerConnection({ iceServers });
  pc.addTransceiver("video", { direction: "recvonly" });
  const control = pc.createDataChannel(CONTROL_CHANNEL);
  const echo = pc.createDataChannel("connection-test", { ordered: false, maxRetransmits: 0 });
  let link: Link | null = null;
  let verdict: TestResult | null = null;
  const progress = (phase: TestProgress["phase"]) => onProgress?.({ phase, link });
  control.onmessage = (e) => {
    const message = typeof e.data === "string" ? decodeControl(e.data) : null;
    if (message?.type === "link") {
      link = message.link;
      progress("measuring");
    } else if (message?.type === "test_result") verdict = message.result;
  };
  const aborted = () => signal?.aborted === true;
  try {
    progress("connecting");
    await pc.setLocalDescription(await pc.createOffer());
    await iceGathered(pc);
    let sdp: string;
    try {
      sdp = await answer(pc.localDescription?.sdp ?? "");
    } catch (e) {
      return { ok: false, stage: "answer", reason: (e as Error).message };
    }
    await pc.setRemoteDescription({ type: "answer", sdp });

    const opened = await new Promise<boolean>((resolve) => {
      if (echo.readyState === "open") return resolve(true);
      echo.onopen = () => resolve(true);
      pc.onconnectionstatechange = () => pc.connectionState === "failed" && resolve(false);
      signal?.addEventListener("abort", () => resolve(false));
      setTimeout(() => resolve(false), connectMs);
    });
    if (aborted()) return { ok: false, stage: "connect", reason: "The test stopped." };
    if (!opened) {
      const where = answerAddress(sdp);
      return {
        ok: false,
        stage: "connect",
        reason: `This browser could not reach the game port${where ? ` at ${where}` : ""} over UDP${
          iceServers.length ? ", nor through the STUN or TURN servers" : ""
        }.`,
      };
    }
    progress("measuring");

    // Pings every 100 ms until the verdict is in (and at least ten are out), then the last
    // ones get their time to come back.
    const meter = new PingMeter();
    echo.onmessage = (e) => meter.received(String(e.data), performance.now());
    const verdictBy = performance.now() + VERDICT_WAIT_MS;
    while (!aborted() && (meter.sent < MIN_PINGS || (!verdict && performance.now() < verdictBy))) {
      echo.send(String(meter.send(performance.now())));
      await sleep(PING_EVERY_MS);
    }
    while (!aborted() && !meter.settled(performance.now())) await sleep(50);
    if (aborted()) return { ok: false, stage: "echo", reason: "The test stopped." };
    if (!meter.back) {
      return { ok: false, stage: "echo", reason: "Connected, but none of the pings came back." };
    }
    return { ok: true, report: { link, verdict, ...meter.summary() } };
  } finally {
    pc.close();
  }
}
