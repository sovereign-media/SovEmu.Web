import { describe, expect, it } from "vitest";
import { CHECK_DURATION_MS, identifyPulses, LatencyCheck } from "./latencyCheck";

/** A check fed `n` reports `every` ms apart from `from`. */
const fed = (n: number, every: number, from = 1000) => {
  const check = new LatencyCheck();
  for (let i = 0; i < n; i++) check.add(from + i * every);
  return check;
};

describe("LatencyCheck", () => {
  it("rates the typical gap between reports, as the Android app does", () => {
    // The same thresholds on both clients: a controller reads Good on one and Slow on the other otherwise.
    expect(fed(200, 8).result()?.verdict).toBe("good");
    expect(fed(200, 16).result()?.summary).toBe("OK: a report about every 16 ms. Fine for most games.");
    expect(fed(200, 25).result()?.verdict).toBe("slow");
  });

  it("counts a report asked about twice only once", () => {
    // The page asks far more often than a pad reports: the same timestamp comes back many times,
    // and counting each would read as gaps of 0 and a perfect controller.
    const check = new LatencyCheck();
    for (let i = 0; i < 100; i++) for (let ask = 0; ask < 5; ask++) check.add(1000 + i * 8);
    expect(check.result()?.reports).toBe(100);
    expect(check.result()?.typicalMs).toBeCloseTo(8);
  });

  it("leaves out a still stick's pause, and says when there was too little movement", () => {
    const check = fed(50, 8);
    check.add(5000); // a pause of seconds: the stick at rest, not the link
    for (let i = 1; i < 50; i++) check.add(5000 + i * 8);
    expect(check.result()?.typicalMs).toBeCloseTo(8);
    expect(fed(20, 8).result()).toBeNull();
  });

  it("runs for its duration from the first report, not from when it was started", () => {
    const check = new LatencyCheck();
    expect(check.done(1_000_000)).toBe(false);
    check.add(500);
    expect(check.done(500 + CHECK_DURATION_MS - 1)).toBe(false);
    expect(check.done(500 + CHECK_DURATION_MS)).toBe(true);
  });
});

describe("identifyPulses", () => {
  it("pulses a pad's player number, and keeps to the four players", () => {
    expect(identifyPulses(0)).toBe(1);
    expect(identifyPulses(3)).toBe(4);
    expect(identifyPulses(9)).toBe(4);
  });
});
