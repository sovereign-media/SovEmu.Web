import { describe, expect, it } from "vitest";
import { answerAddress, jitter, PingMeter, reportRows, selectedPair } from "./connectionTest";
import type { Link } from "./protocol";

const stats = (localType: string) => [
  { id: "T1", type: "transport", selectedCandidatePairId: "P2" },
  { id: "P1", type: "candidate-pair", localCandidateId: "L1", remoteCandidateId: "R1", state: "failed" },
  {
    id: "P2",
    type: "candidate-pair",
    localCandidateId: "L2",
    remoteCandidateId: "R1",
    state: "succeeded",
    nominated: true,
  },
  { id: "L1", type: "local-candidate", candidateType: "host", protocol: "udp" },
  { id: "L2", type: "local-candidate", candidateType: localType, protocol: "udp" },
  { id: "R1", type: "remote-candidate", candidateType: "host", address: "192.168.1.20", port: 50003 },
];

describe("connection test", () => {
  it("times the pings that come back, and counts the rest as lost", () => {
    const meter = new PingMeter();
    for (const at of [0, 100, 200, 300]) meter.send(at);
    meter.received("0", 20);
    meter.received("1", 130);
    meter.received("1", 140); // a duplicate is not a second round trip
    meter.received("3", 325);
    meter.received("2", 2300); // back after the 2 s it had: lost
    meter.received("nonsense", 50);
    expect(meter.summary()).toEqual({ rttMs: 25, jitterMs: 7.5, sent: 4, lost: 1 });
  });

  it("waits for each ping until it is back or its 2 s are up", () => {
    const meter = new PingMeter();
    meter.send(0);
    meter.send(100);
    meter.received("0", 10);
    expect(meter.settled(500)).toBe(false);
    expect(meter.settled(2100)).toBe(true);
  });

  it("measures jitter between consecutive round trips, as they were taken", () => {
    expect(jitter([10, 20, 10, 20])).toBe(10);
    expect(jitter([10, 10, 10])).toBe(0);
    expect(jitter([10])).toBeNaN();
  });

  it("shows the speed, the round trip and the path as the worker reports them", () => {
    const link: Link = {
      state: "done",
      elapsedMs: 1200,
      budgetMs: 5000,
      path: "direct",
      clientEnd: "nat",
      serverEnd: "public",
      estimateKbps: 18_200,
      startKbps: 12_500,
      rttMs: 21,
      stoppedBy: "ceiling",
    };
    expect(reportRows({ link, verdict: null, rttMs: 23.4, jitterMs: 1.26, sent: 12, lost: 1 })).toEqual([
      ["Speed", "18.2 Mbit/s"],
      ["Round trip", "23 ms"],
      ["Jitter", "1.3 ms"],
      ["Pings lost", "1 of 12"],
      ["Network", "Remote"],
      ["TURN server", "No"],
      ["Transport", "UDP"],
      ["Path", "STUN → public address"],
    ]);
    // An older worker sends no link: the round trip still shows, the speed is not measured.
    expect(reportRows({ link: null, verdict: null, rttMs: 4, jitterMs: Number.NaN, sent: 10, lost: 0 })).toEqual([
      ["Speed", "Not measured"],
      ["Round trip", "4.0 ms"],
      ["Jitter", "–"],
      ["Pings lost", "0 of 10"],
    ]);
  });

  it("finds the pair the transport selected, else the nominated one", () => {
    expect(selectedPair(stats("srflx"))?.local?.id).toBe("L2");
    const noTransport = stats("host").filter((s) => s.type !== "transport");
    expect(selectedPair(noTransport)?.pair.id).toBe("P2");
    expect(selectedPair([])).toBeNull();
  });

  it("reads the game port from the server's answer", () => {
    const sdp = "v=0\r\na=ice-lite\r\na=candidate:1 1 udp 2130706431 203.0.113.7 50001 typ host\r\n";
    expect(answerAddress(sdp)).toBe("203.0.113.7:50001");
    expect(answerAddress("a=candidate:1 1 udp 1 ::1 50002 typ host")).toBe("[::1]:50002");
    expect(answerAddress("v=0")).toBeNull();
  });
});
