// Latency and stream health, sampled once a second whether or not the overlay is open (the
// worker's stats need them). Only the receivers are asked, not the whole peer connection: the
// video receiver's report holds its inbound-rtp and what that references (codec, transport, the
// selected candidate pair and its two candidates), all the video numbers, the round trip and the
// path need, once video flows: before the receiver's first packet its report has no inbound-rtp,
// so none of what it references either, and the worker's check of the connection (#243) needs the
// round trip and the path before any video. Until then the whole connection is asked. Sound changes slowly and only shows in the overlay and the packets lost, so the
// audio receiver is asked every fifth second, its last numbers kept in between.

import { selectedPair } from "./connectionTest";
import { clientPath, networkItems } from "./link";
import { median } from "./numbers";
import { decoderLabel, pipelineItems } from "./pipeline";
import type { ClientFacts, ClientStats } from "./protocol";
import type { Session } from "./session";

export interface StatItem {
  label: string;
  value: string;
}

/** What the overlay shows: its rows, the same numbers for the worker, and the facts beside them. */
export interface StatsSample {
  items: StatItem[];
  numbers: ClientStats;
  /** What rarely changes (the decoder, once the browser names it): told apart from the stats. */
  facts: ClientFacts;
  /** Sound's wait in its jitter buffer, ms (NaN where unknown): the graph's third line, not sent. */
  audioMs?: number;
}

type Inbound = RTCInboundRtpStreamStats & Record<string, number>;

/** What the sampler reads: the session's receivers and what it measured itself. */
export type StatsSource = Pick<
  Session,
  "pc" | "videoReceiver" | "audioReceiver" | "inputRtts" | "latency" | "pipeline" | "link"
>;

/** The audio receiver is asked once every this many samples. */
export const AUDIO_EVERY = 5;

/** Sound's numbers, as last worked out. */
type Audio = { ms: number; targetMs: number; lost: number };
const NO_AUDIO: Audio = { ms: NaN, targetMs: NaN, lost: 0 };

/** The `kind` inbound-rtp stream of a report, if it has one yet. */
const inbound = (report: RTCStatsReport, kind: "video" | "audio"): Inbound | undefined => {
  let found: Inbound | undefined;
  report.forEach((s) => {
    if (s.type === "inbound-rtp" && s.kind === kind) found = s;
  });
  return found;
};

const fmt = (x: number, unit = "", digits = 0) => (Number.isFinite(x) ? `${x.toFixed(digits)}${unit}` : "–");

/** Nearest-rank percentile, as the Android client computes it. */
function percentile(values: number[], p: number): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length, Math.max(1, Math.ceil((p / 100) * s.length))) - 1];
}

export class StatsSampler {
  private last: { t: number; video?: Inbound } | null = null;
  private ticks = 0;
  private lastAudio: Inbound | undefined;
  private audio: Audio = NO_AUDIO;
  /** Video has arrived: from then on its receiver alone is asked. */
  private videoFlows = false;

  async sample(session: StatsSource): Promise<StatsSample> {
    const report = await (this.videoFlows ? session.videoReceiver : session.pc).getStats();
    if (this.ticks++ % AUDIO_EVERY === 0) await this.sampleAudio(session.audioReceiver);
    const now = { t: performance.now(), video: inbound(report, "video") };
    if (now.video) this.videoFlows = true;
    const chosen = selectedPair(report.values());
    const pair = chosen?.pair as RTCIceCandidatePairStats | undefined;
    const prev = this.last;
    this.last = now;
    const v = now.video;
    const pv = prev?.video;
    const netRtt = pair?.currentRoundTripTime !== undefined ? pair.currentRoundTripTime * 1000 : NaN;
    const path = clientPath(chosen?.local);
    const network = networkItems(
      chosen?.local,
      chosen?.remote,
      session.link,
      session.pipeline?.video.estimateKbps ?? 0,
    );
    // Before the first frame (the worker checking the connection): the path and the round
    // trip already go to the worker, which needs them to judge the link.
    if (!v) return { items: network, numbers: { net_rtt_ms: netRtt, path }, facts: {} };

    const delta = (key: string) => (pv ? (v[key] ?? 0) - (pv[key] ?? 0) : 0);
    const dt = prev ? (now.t - prev.t) / 1000 : 0;
    const kbps = dt ? (delta("bytesReceived") * 8) / 1000 / dt : NaN;
    const emitted = delta("jitterBufferEmittedCount");
    const jitterMs = emitted ? (delta("jitterBufferDelay") / emitted) * 1000 : NaN;
    const decoded = delta("framesDecoded");
    const decodeMs = decoded ? (delta("totalDecodeTime") / decoded) * 1000 : NaN;
    const { ms: audioMs, targetMs: audioTargetMs } = this.audio;
    const inputRtt = median(session.inputRtts);
    // Button to pixel, roughly: the input round trip (input reaches the core and the frame
    // comes back), plus half a frame of alignment, ~2 ms encode, jitter buffer, decode and
    // half a display refresh at 60 Hz.
    const estimate = inputRtt + 8 + 2 + (jitterMs || 0) + (decodeMs || 0) + 8;
    // WebRTC's counts are signed (duplicates can outnumber losses); the worker reads a count.
    const lost = Math.max(0, v.packetsLost ?? 0) + this.audio.lost;

    const p95 = percentile(session.inputRtts, 95);
    const numbers: ClientStats = {
      estimate_ms: estimate,
      input_to_frame_ms: session.latency.medianMs,
      input_rtt_p50_ms: inputRtt,
      input_rtt_p95_ms: p95,
      net_rtt_ms: netRtt,
      jitter_ms: jitterMs,
      decode_ms: decodeMs,
      width: v.frameWidth,
      height: v.frameHeight,
      fps: v.framesPerSecond,
      kbps,
      packets_lost: lost,
      frames_dropped: v.framesDropped,
      path,
    };
    const facts: ClientFacts =
      typeof v.decoderImplementation === "string" && v.decoderImplementation
        ? { decoder: v.decoderImplementation }
        : {};
    const items = [
      { label: "Estimated button→pixel", value: fmt(estimate, " ms") },
      { label: "Measured button→frame", value: fmt(session.latency.medianMs, " ms") },
      {
        label: "Input round trip",
        value: Number.isFinite(inputRtt) ? `${fmt(inputRtt, " ms")} · p95 ${fmt(p95)}` : "–",
      },
      { label: "Network RTT", value: fmt(netRtt, " ms", 1) },
      { label: "Jitter buffer", value: fmt(jitterMs, " ms", 1) },
      {
        label: "Audio delay",
        value: Number.isFinite(audioMs)
          ? `${fmt(audioMs, " ms")}${Number.isFinite(audioTargetMs) ? ` · target ${fmt(audioTargetMs)}` : ""}`
          : "–",
      },
      { label: "Decode", value: fmt(decodeMs, " ms", 1) },
      {
        label: "Video",
        value: `${v.frameWidth ?? "?"}×${v.frameHeight ?? "?"} @ ${fmt(v.framesPerSecond ?? NaN)} fps`,
      },
      { label: "Bitrate", value: fmt(kbps, " kbps") },
      { label: "Packets lost", value: String(lost) },
    ];
    const decoder = decoderLabel(v.decoderImplementation, v.powerEfficientDecoder);
    if (decoder) items.push({ label: "Decoder", value: decoder });
    // The server's side, as its worker last said.
    if (session.pipeline) items.push(...pipelineItems(session.pipeline));
    items.push(...network);
    return { items, numbers, facts, audioMs };
  }

  /** Sound's wait in its jitter buffer, and the wait it aims for, per sample emitted since it was last asked. */
  private async sampleAudio(receiver: RTCRtpReceiver) {
    const a = inbound(await receiver.getStats(), "audio");
    const pa = this.lastAudio;
    this.lastAudio = a;
    if (!a) return;
    const delta = (key: string) => (pa ? (a[key] ?? 0) - (pa[key] ?? 0) : 0);
    const emitted = delta("jitterBufferEmittedCount");
    this.audio = {
      ms: emitted > 0 ? (delta("jitterBufferDelay") / emitted) * 1000 : NaN,
      targetMs: emitted > 0 ? (delta("jitterBufferTargetDelay") / emitted) * 1000 : NaN,
      lost: Math.max(0, a.packetsLost ?? 0),
    };
  }
}

/**
 * Each sample to whatever shows it (the stats overlay), without going through the play page's
 * state: a refresh once a second re-renders the overlay alone.
 */
export class StatsFeed {
  private listeners = new Set<(sample: StatsSample) => void>();

  publish(sample: StatsSample) {
    for (const listener of this.listeners) listener(sample);
  }

  /** Calls `listener` with every sample from now on, until the returned function is called. */
  subscribe(listener: (sample: StatsSample) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
