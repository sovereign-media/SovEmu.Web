import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "./session";
import { StatsSampler } from "./stats";

/** A session whose `getStats` answers with the reports given, one per sample. */
function session(reports: Record<string, unknown>[][], inputRtts: number[] = [20, 30, 40]): Session {
  let i = 0;
  const pc = {
    getStats: async () => {
      const report = new Map((reports[Math.min(i++, reports.length - 1)] ?? []).map((s, n) => [String(n), s]));
      return report;
    },
  };
  return { pc, inputRtts, latency: { medianMs: 55 }, pipeline: null } as unknown as Session;
}

const video = (over: Record<string, number | string> = {}) => ({
  type: "inbound-rtp",
  kind: "video",
  bytesReceived: 0,
  jitterBufferDelay: 0,
  jitterBufferEmittedCount: 0,
  framesDecoded: 0,
  totalDecodeTime: 0,
  frameWidth: 256,
  frameHeight: 240,
  framesPerSecond: 60,
  packetsLost: 0,
  ...over,
});

describe("StatsSampler", () => {
  let now = 0;
  beforeEach(() => {
    now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
  });
  afterEach(() => vi.restoreAllMocks());

  it("before the first frame, sends the worker the path and round trip it checks the link with", async () => {
    // #243: the worker sends no video while it checks the connection, and needs to know the
    // relay's transport (only this browser can tell) and whether the round trip rises.
    const pair = [
      { id: "t", type: "transport", selectedCandidatePairId: "p" },
      { id: "p", type: "candidate-pair", localCandidateId: "l", remoteCandidateId: "r", currentRoundTripTime: 0.024 },
      { id: "l", type: "local-candidate", candidateType: "relay", protocol: "udp", relayProtocol: "tcp" },
      { id: "r", type: "remote-candidate", candidateType: "host" },
    ];
    const { items, numbers } = await new StatsSampler().sample(session([pair]));
    expect(numbers).toEqual({ net_rtt_ms: 24, path: "relay-tcp" });
    expect(items.map((i) => i.label)).toEqual(["TURN server", "Transport", "Path", "Measured at start"]);
  });

  it("has nothing to say before ICE has chosen a pair", async () => {
    const { items, numbers } = await new StatsSampler().sample(session([[]]));
    expect(numbers.path).toBeUndefined();
    expect(items).toEqual([{ label: "Measured at start", value: "not measured" }]);
  });

  it("works rates out between two samples, not from the first alone", async () => {
    const sampler = new StatsSampler();
    const s = session([
      [video()],
      // One second later: 125 kB, 60 frames out of the jitter buffer that held them 0.6 s in
      // all, 60 decoded in 0.3 s.
      [
        video({
          bytesReceived: 125_000,
          jitterBufferDelay: 0.6,
          jitterBufferEmittedCount: 60,
          framesDecoded: 60,
          totalDecodeTime: 0.3,
          packetsLost: 2,
        }),
        { type: "candidate-pair", nominated: true, state: "succeeded", currentRoundTripTime: 0.004 },
      ],
    ]);
    // The first sample has nothing to compare with: a rate would be a guess, so it is "unknown".
    const first = await sampler.sample(s);
    expect(Number.isNaN(first.numbers.kbps)).toBe(true);
    expect(first.items.find((i) => i.label === "Bitrate")?.value).toBe("–");

    now = 1000;
    const { numbers, items } = await sampler.sample(s);
    expect(numbers.kbps).toBe(1000);
    expect(numbers.jitter_ms).toBeCloseTo(10);
    expect(numbers.decode_ms).toBeCloseTo(5);
    expect(numbers.net_rtt_ms).toBeCloseTo(4);
    expect(numbers.packets_lost).toBe(2);
    // The input round trip is the median of what the acks measured; p95 the nearest rank.
    expect(numbers.input_rtt_p50_ms).toBe(30);
    expect(numbers.input_rtt_p95_ms).toBe(40);
    // Button to pixel: the input round trip, half a frame, encode, jitter, decode, half a refresh.
    expect(numbers.estimate_ms).toBeCloseTo(30 + 8 + 2 + 10 + 5 + 8);
    expect(items.find((i) => i.label === "Video")?.value).toBe("256×240 @ 60 fps");
    expect(items.find((i) => i.label === "Network RTT")?.value).toBe("4.0 ms");
  });

  it("tells the decoder apart from the stats, as a fact", async () => {
    // The decoder rarely changes: it goes once on the control channel as `facts`, and a
    // stats message carries only the stream's numbers.
    const s = session([[video({ decoderImplementation: "ExternalDecoder" })]]);
    const { numbers, facts } = await new StatsSampler().sample(s);
    expect(facts).toEqual({ decoder: "ExternalDecoder" });
    expect(numbers).not.toHaveProperty("decoder");
    // A browser that names no decoder (Firefox, Safari) has no facts to tell.
    const none = await new StatsSampler().sample(session([[video()]]));
    expect(none.facts).toEqual({});
  });

  it("leaves out the jitter and decode it cannot work out, rather than dividing by zero", async () => {
    const sampler = new StatsSampler();
    const s = session([[video()], [video({ bytesReceived: 1000 })]]);
    await sampler.sample(s);
    now = 500;
    const { numbers, items } = await sampler.sample(s);
    expect(numbers.kbps).toBe(16);
    expect(Number.isNaN(numbers.jitter_ms)).toBe(true);
    expect(items.find((i) => i.label === "Decode")?.value).toBe("–");
    // The estimate still stands, without the parts nobody measured.
    expect(numbers.estimate_ms).toBeCloseTo(30 + 8 + 2 + 8);
  });

  it("shows the input round trip's p95 beside its median, as the Android app does", async () => {
    const { items } = await new StatsSampler().sample(session([[video()]]));
    expect(items.find((i) => i.label === "Input round trip")?.value).toBe("30 ms · p95 40");
  });

  it("works sound's delay out per sample emitted, with the wait it aims for", async () => {
    // Sound is judged by how long it waits in its buffer: a running total alone would grow
    // with the session and say nothing about now.
    const audio = (over: Record<string, number> = {}) => ({
      type: "inbound-rtp",
      kind: "audio",
      jitterBufferDelay: 0,
      jitterBufferTargetDelay: 0,
      jitterBufferEmittedCount: 0,
      ...over,
    });
    const sampler = new StatsSampler();
    const s = session([
      [video(), audio()],
      [video(), audio({ jitterBufferDelay: 3840, jitterBufferTargetDelay: 2880, jitterBufferEmittedCount: 48_000 })],
    ]);
    const first = await sampler.sample(s);
    expect(first.items.find((i) => i.label === "Audio delay")?.value).toBe("–");
    now = 1000;
    const { items, audioMs } = await sampler.sample(s);
    expect(audioMs).toBeCloseTo(80);
    expect(items.find((i) => i.label === "Audio delay")?.value).toBe("80 ms · target 60");
  });
});
