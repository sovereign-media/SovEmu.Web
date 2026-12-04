import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeStats } from "./protocol";
import { AUDIO_EVERY, StatsFeed, type StatsSample, StatsSampler, type StatsSource } from "./stats";

type Stat = Record<string, unknown>;

/** A receiver whose `getStats` answers with the reports given, one per call (the last again after). */
function receiver(reports: Stat[][]) {
  let i = 0;
  const getStats = vi.fn(async () => {
    const report = reports[Math.min(i++, reports.length - 1)] ?? [];
    return new Map(report.map((s, n) => [String(s.id ?? n), s]));
  });
  return { getStats } as unknown as RTCRtpReceiver & { getStats: typeof getStats };
}

/**
 * A session whose video receiver answers with `reports` and its audio one with `audio`'s. The
 * whole connection (asked until video flows) is given its own reports in `pc`; without, it is
 * the video receiver itself, so the reports follow one another whichever is asked.
 */
function session(
  reports: Stat[][],
  inputRtts: number[] = [20, 30, 40],
  audio: Stat[][] = [],
  pc?: Stat[][],
): StatsSource {
  const video = receiver(reports);
  return {
    pc: pc ? receiver(pc) : video,
    videoReceiver: video,
    audioReceiver: receiver(audio),
    inputRtts,
    latency: { medianMs: 55 },
    pipeline: null,
    link: null,
  } as unknown as StatsSource;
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

  it("before the first frame, sends the worker the round trip it checks the link with", async () => {
    // #243: the worker sends no video while it checks the connection, and needs to know whether
    // the round trip rises. How the player is connected it sees for itself (SovEmu#393).
    const pair = [
      { id: "t", type: "transport", selectedCandidatePairId: "p" },
      { id: "p", type: "candidate-pair", localCandidateId: "l", remoteCandidateId: "r", currentRoundTripTime: 0.024 },
      { id: "l", type: "local-candidate", candidateType: "relay", protocol: "udp", relayProtocol: "tcp" },
      { id: "r", type: "remote-candidate", candidateType: "host" },
    ];
    const { items, numbers } = await new StatsSampler().sample(session([pair]));
    expect(numbers).toEqual({ net_rtt_ms: 24 });
    // The Network rows wait for the worker's `link`.
    expect(items.map((i) => i.label)).toEqual(["Measured at start"]);
  });

  it("has nothing to say before ICE has chosen a pair", async () => {
    const { items, numbers } = await new StatsSampler().sample(session([[]]));
    expect(numbers.net_rtt_ms).toBeNaN();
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
    const s = session([[video()]], undefined, [
      [audio()],
      [audio({ jitterBufferDelay: 3840, jitterBufferTargetDelay: 2880, jitterBufferEmittedCount: 48_000 })],
    ]);
    const first = await sampler.sample(s);
    expect(first.items.find((i) => i.label === "Audio delay")?.value).toBe("–");
    // The audio receiver is asked again on the fifth sample after.
    let sample: StatsSample = first;
    for (let n = 1; n <= AUDIO_EVERY; n++) {
      now = n * 1000;
      sample = await sampler.sample(s);
    }
    expect(sample.audioMs).toBeCloseTo(80);
    expect(sample.items.find((i) => i.label === "Audio delay")?.value).toBe("80 ms · target 60");
  });

  it("asks the audio receiver every fifth sample, keeping its numbers in between", async () => {
    // Sound's numbers change slowly; asking for them every second costs for nothing.
    const sampler = new StatsSampler();
    const s = session([[video()]], undefined, [[{ type: "inbound-rtp", kind: "audio", packetsLost: 4 }]]);
    const lost: (number | undefined)[] = [];
    for (let n = 0; n < 2 * AUDIO_EVERY + 1; n++) {
      now = n * 1000;
      lost.push((await sampler.sample(s)).numbers.packets_lost);
    }
    expect(s.audioReceiver.getStats).toHaveBeenCalledTimes(3);
    expect(s.videoReceiver.getStats).toHaveBeenCalledTimes(2 * AUDIO_EVERY + 1);
    // The audio's packets lost count every second, not only when it was asked.
    expect(lost.every((n) => n === 4)).toBe(true);
  });

  it("finds everything it reads in the video receiver's own report", async () => {
    // A receiver's report: its inbound-rtp and what that references (the codec, the transport,
    // the selected pair and its two candidates), and nothing of the rest of the connection.
    const report: Stat[] = [
      video({
        id: "IT01V",
        transportId: "T01",
        codecId: "C01",
        bytesReceived: 125_000,
        framesDecoded: 60,
        totalDecodeTime: 0.3,
        jitterBufferDelay: 0.6,
        jitterBufferEmittedCount: 60,
        framesDropped: 1,
        decoderImplementation: "ExternalDecoder",
        powerEfficientDecoder: 1,
      }),
      { id: "C01", type: "codec", mimeType: "video/VP9" },
      { id: "T01", type: "transport", selectedCandidatePairId: "CP01" },
      {
        id: "CP01",
        type: "candidate-pair",
        localCandidateId: "L1",
        remoteCandidateId: "R1",
        currentRoundTripTime: 0.012,
      },
      { id: "L1", type: "local-candidate", candidateType: "relay", protocol: "udp", relayProtocol: "tls" },
      { id: "R1", type: "remote-candidate", candidateType: "host" },
    ];
    const sampler = new StatsSampler();
    const s = session([[video({ id: "IT01V", transportId: "T01" }), ...report.slice(1)], report]);
    await sampler.sample(s);
    now = 1000;
    const { numbers, facts, items } = await sampler.sample(s);
    expect(numbers).toMatchObject({
      kbps: 1000,
      decode_ms: 5,
      jitter_ms: 10,
      net_rtt_ms: 12,
      frames_dropped: 1,
      width: 256,
      height: 240,
      fps: 60,
    });
    expect(facts).toEqual({ decoder: "ExternalDecoder" });
    // The relay candidate in the report is not what the Network rows say: they wait for the
    // worker's `link` (SovEmu#393).
    expect(items.find((i) => i.label === "TURN server")).toBeUndefined();
    expect(items.find((i) => i.label === "Path")).toBeUndefined();
  });

  it("sends the worker the same stats keys as before the receivers were asked", async () => {
    // What the worker reads must not change with how the browser is asked.
    const sampler = new StatsSampler();
    const s = session([[video()], [video({ bytesReceived: 1000, framesDecoded: 60, totalDecodeTime: 0.3 })]]);
    await sampler.sample(s);
    now = 1000;
    const { numbers } = await sampler.sample(s);
    expect(Object.keys(JSON.parse(encodeStats(numbers))).sort()).toEqual(
      [
        "type",
        "estimate_ms",
        "input_rtt_p50_ms",
        "input_rtt_p95_ms",
        "input_to_frame_ms",
        "decode_ms",
        "width",
        "height",
        "fps",
        "kbps",
        "packets_lost",
      ].sort(),
    );
  });
});

describe("before the first video", () => {
  beforeEach(() => vi.spyOn(performance, "now").mockImplementation(() => 0));
  afterEach(() => vi.restoreAllMocks());

  it("asks the whole connection, whose pair a receiver's report has none of yet", async () => {
    // Before its first packet a receiver's report holds no inbound-rtp, so no transport, pair
    // or candidates: the worker's check of the connection (#243) would get no round trip.
    const pair: Stat[] = [
      { id: "T", type: "transport", selectedCandidatePairId: "P" },
      { id: "P", type: "candidate-pair", localCandidateId: "L", remoteCandidateId: "R", currentRoundTripTime: 0.03 },
      { id: "L", type: "local-candidate", candidateType: "relay", relayProtocol: "udp" },
      { id: "R", type: "remote-candidate", candidateType: "host" },
      { id: "A", type: "inbound-rtp", kind: "audio", packetsLost: 0 },
    ];
    const receiverBefore: Stat[] = [{ id: "C", type: "codec", mimeType: "video/VP9" }];
    const flowing: Stat[] = [video({ id: "V", transportId: "T" }), ...pair.slice(0, 4)];
    const s = session([receiverBefore, flowing], undefined, [], [pair, [...pair, video({ id: "V" })]]);
    const sampler = new StatsSampler();
    const before = await sampler.sample(s);
    expect(before.numbers).toEqual({ net_rtt_ms: 30 });
    expect(s.videoReceiver.getStats).not.toHaveBeenCalled();
    // The audio stream in the connection's report is not mistaken for the video.
    expect(before.items.some((i) => i.label === "Video")).toBe(false);
    // Video arrives: the whole connection says so once, then its receiver alone is asked.
    await sampler.sample(s);
    await sampler.sample(s);
    expect(s.pc.getStats).toHaveBeenCalledTimes(2);
    expect(s.videoReceiver.getStats).toHaveBeenCalledTimes(1);
  });
});

describe("StatsFeed", () => {
  it("hands each sample to those listening, until they stop", () => {
    // The overlay listens while it is up: once closed it must not be called (a closed screen).
    const feed = new StatsFeed();
    const got: StatsSample[] = [];
    const stop = feed.subscribe((s) => got.push(s));
    const sample: StatsSample = { items: [], numbers: {}, facts: {} };
    feed.publish(sample);
    stop();
    feed.publish(sample);
    expect(got).toEqual([sample]);
  });
});
