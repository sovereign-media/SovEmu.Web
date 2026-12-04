import { describe, expect, it } from "vitest";
import { measuredLabel, networkItems, networkLabel, pathLabel, rateLabel, transportLabel } from "./link";
import type { Link } from "./protocol";

const done = (over: Partial<Link> = {}): Link => ({
  state: "done",
  elapsedMs: 640,
  budgetMs: 2000,
  path: "relay-udp",
  clientEnd: "relay",
  serverEnd: "relay",
  estimateKbps: 18200,
  startKbps: 12000,
  rttMs: 24.5,
  stoppedBy: "ceiling",
  ...over,
});

describe("the Network rows", () => {
  it("names the pair as the worker sees it, the transport and the network", () => {
    // A phone on mobile data reaching the server's router read `STUN → host` from WebRTC's
    // candidate types (SovEmu.Android#194).
    expect(pathLabel(done({ path: "direct", clientEnd: "nat", serverEnd: "public" }))).toBe("STUN → public address");
    expect(pathLabel(done({ path: "lan", clientEnd: "host", serverEnd: "host" }))).toBe("host → host");
    expect(pathLabel(done())).toBe("relay");
    expect(pathLabel(done({ clientEnd: "", serverEnd: "" }))).toBeNull();
    expect(pathLabel(null)).toBeNull();
    expect(transportLabel("relay-tcp")).toBe("TCP to the relay");
    expect(transportLabel("relay-udp")).toBe("UDP to the relay");
    expect(transportLabel("direct")).toBe("UDP");
    expect(transportLabel("")).toBeNull();
    // The loading screen says only where the player is; the details are in the overlay.
    expect(networkLabel("lan")).toBe("Home network");
    expect(networkLabel("relay-tcp")).toBe("Remote");
    expect(networkLabel("")).toBeNull();
    expect(rateLabel(18200)).toBe("18.2 Mbit/s");
    expect(rateLabel(850)).toBe("850 kbit/s");
  });

  it("says what was measured at the start, and when nothing was", () => {
    expect(measuredLabel(done())).toBe("18.2 Mbit/s in 0.6 s (reached the ceiling)");
    expect(measuredLabel(done({ stoppedBy: "off", estimateKbps: 0 }))).toBe("not measured (turned off)");
    expect(measuredLabel(null)).toBe("not measured");
    expect(measuredLabel(done({ state: "probing" }))).toBe("not measured");
  });

  it("are the worker's, and wait for it", () => {
    expect(networkItems(null, 0)).toEqual([{ label: "Measured at start", value: "not measured" }]);
    const items = networkItems(done({ path: "relay-tcp", stoppedBy: "off", estimateKbps: 0, startKbps: 0 }), 0);
    expect(items).toEqual([
      { label: "Network", value: "Remote" },
      { label: "TURN server", value: "Yes" },
      { label: "Transport", value: "TCP to the relay" },
      { label: "Path", value: "relay" },
      { label: "Measured at start", value: "not measured (turned off)" },
    ]);
    const full = networkItems(done(), 15400);
    expect(full[0]).toEqual({ label: "Network", value: "Remote" });
    expect(full.slice(-2)).toEqual([
      { label: "Started at", value: "12.0 Mbit/s" },
      { label: "Estimate now", value: "15.4 Mbit/s" },
    ]);
  });
});
