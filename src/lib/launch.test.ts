import { describe, expect, it, vi } from "vitest";
import {
  describeConnecting,
  describeFirstPicture,
  describeLink,
  describeStart,
  ForwardOnly,
  followStart,
  loadingBackground,
  newStartId,
  RECONNECT_REFILL_MS,
  reconnectsUsed,
} from "./launch";
import type { Link } from "./protocol";

const status = (over: object) =>
  ({ phase: "CONTENT", elapsedMs: 0, phaseMs: 0, ...over }) as Parameters<typeof describeStart>[0];

describe("the loading bar", () => {
  it("is exact when the total is known", () => {
    const half = describeStart(status({ read: 32 * 1024 * 1024, total: 64 * 1024 * 1024, elapsedMs: 5000 }));
    expect(half.label).toBe("Loading the game");
    expect(half.detail).toBe("32 of 64 MB · 5 s");
    expect(half.fraction).toBeCloseTo(0.18 + 0.67 / 2);
  });

  it("eases forward and counts bytes when the total is not known", () => {
    const early = describeStart(status({ read: 3 * 1024 * 1024, phaseMs: 1000 }));
    const later = describeStart(status({ read: 250 * 1024 * 1024, phaseMs: 30000 }));
    expect(early.detail).toBe("3 MB read");
    expect(later.detail).toBe("250 MB read");
    expect(later.fraction).toBeGreaterThan(early.fraction);
    expect(later.fraction).toBeLessThan(0.85);
  });

  it("names every phase and reports failure", () => {
    expect(describeStart(status({ phase: "STOPPING" })).label).toBe("Saving your last game");
    expect(describeStart(status({ phase: "CORE" })).fraction).toBeCloseTo(0.12);
    // Ready leaves the bar's last stretch to checking the connection and the first picture.
    expect(describeStart(status({ phase: "READY" })).fraction).toBe(0.85);
    const failed = describeStart(status({ phase: "FAILED", error: "no core installed" }));
    expect([failed.label, failed.detail]).toEqual(["Could not start", "no core installed"]);
  });

  it("never moves backwards", () => {
    const bar = new ForwardOnly();
    expect(bar.next(0.5)).toBe(0.5);
    expect(bar.next(0.3)).toBe(0.5);
    expect(bar.next(2)).toBe(1);
  });

  it("makes ids the server accepts", () => {
    expect(newStartId()).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });
});

describe("waiting for the first picture", () => {
  it("counts the wait, and says how to leave a game that never draws", () => {
    expect(describeFirstPicture(500)).toMatchObject({ label: "Starting the game", detail: "" });
    expect(describeFirstPicture(6200).detail).toBe("6 s");
    expect(describeFirstPicture(21_000).detail).toBe("21 s · still no picture: Escape opens the menu");
  });

  it("creeps the bar on from the check's end, never reaching full", () => {
    // A BIOS can boot for seconds: a bar held flat looked stuck. Full is the picture itself.
    expect(describeFirstPicture(0).fraction).toBeCloseTo(0.97);
    expect(describeFirstPicture(8000).fraction).toBeGreaterThan(0.98);
    expect(describeFirstPicture(600_000).fraction).toBeLessThanOrEqual(0.995);
  });
});

describe("checking the connection", () => {
  const link = (over: Partial<Link> = {}): Link => ({
    state: "probing",
    elapsedMs: 0,
    budgetMs: 2000,
    path: "",
    estimateKbps: 0,
    startKbps: 0,
    rttMs: null,
    stoppedBy: "",
    ...over,
  });

  it("moves the bar from ready to almost full over the check's budget", () => {
    // The worker sends no video while it checks: without this stage the bar would sit at
    // "Ready" for up to two seconds with nothing said.
    expect(describeLink(link()).fraction).toBeCloseTo(0.85);
    expect(describeLink(link({ elapsedMs: 1000 })).fraction).toBeCloseTo(0.91);
    expect(describeLink(link({ elapsedMs: 5000 })).fraction).toBeCloseTo(0.97);
    expect(describeLink(link({ budgetMs: 0 })).fraction).toBeCloseTo(0.97);
    expect(describeLink(link()).label).toBe("Checking your connection");
  });

  it("says it is connecting until the worker is reached", () => {
    // Otherwise the screen read "Starting the game" for a second or two before it went back to
    // checking the connection.
    expect(describeConnecting(500)).toMatchObject({ label: "Connecting", detail: "" });
    expect(describeConnecting(4200).detail).toBe("4 s");
    // The Android app's: the hint is the first picture's wait alone.
    expect(describeConnecting(21_000).detail).toBe("21 s");
    expect(describeConnecting(500, 1).label).toBe("Reconnecting");
  });

  it("creeps the bar while connecting, but never into the check's stretch", () => {
    // The check starts again from 0.85; a bar past 0.88 would visibly jump back (ForwardOnly
    // would hold it instead, and the check would look frozen).
    expect(describeConnecting(0).fraction).toBeCloseTo(0.85);
    expect(describeConnecting(3000).fraction).toBeGreaterThan(0.86);
    expect(describeConnecting(600_000).fraction).toBeLessThanOrEqual(0.88);
  });

  it("leaves where the player is to the network chip", () => {
    // The chip in the corner says Home network or Remote; the bar's detail stays free for the wait.
    expect(describeLink(link({ path: "lan" })).detail).toBe("");
    expect(describeFirstPicture(4000).detail).toBe("4 s");
  });
});

describe("the loading screen's background", () => {
  it("shows where the player left off, else the game, else its box blurred", () => {
    // Continuing: the save's own screenshot, so the player sees where they will be.
    expect(loadingBackground("save.png", "shot.webp", "box.webp")).toEqual({
      url: "save.png",
      pixelated: true,
      blurred: false,
    });
    expect(loadingBackground(null, "shot.webp", "box.webp")).toEqual({
      url: "shot.webp",
      pixelated: false,
      blurred: false,
    });
    expect(loadingBackground(undefined, null, "box.webp")).toEqual({
      url: "box.webp",
      pixelated: false,
      blurred: true,
    });
    expect(loadingBackground(null, null, null)).toBeNull();
  });
});

describe("reconnectsUsed", () => {
  it("keeps counting while connections fail or drop soon after connecting", () => {
    expect(reconnectsUsed(2, null)).toBe(2);
    expect(reconnectsUsed(2, RECONNECT_REFILL_MS - 1)).toBe(2);
  });

  it("gives the reconnects back once a connection has stayed up", () => {
    expect(reconnectsUsed(3, RECONNECT_REFILL_MS)).toBe(0);
    expect(reconnectsUsed(1, 60 * 60_000)).toBe(0);
  });
});

describe("followStart", () => {
  type Status = Parameters<typeof describeStart>[0] & { session?: { id: string } | null };
  const at = (phase: Status["phase"], over: Partial<Status> = {}): Status => ({
    phase,
    elapsedMs: 0,
    phaseMs: 0,
    ...over,
  });
  /** `progress` answering each status in turn, and the sleeps asked for. */
  const polls = (...answers: (Status | Error)[]) => {
    const progress = vi.fn(async () => {
      const next = answers.shift();
      if (!next || next instanceof Error) throw next ?? new Error("asked once too often");
      return next;
    });
    const sleeps: number[] = [];
    const sleep = async (ms: number) => void sleeps.push(ms);
    return { progress, sleep, sleeps };
  };

  it("begins, then polls every 250 ms until ready, with the session ready gives", async () => {
    // beginSession answers at once: the session comes only with READY, from startProgress.
    const { progress, sleep, sleeps } = polls(
      at("CORE"),
      at("CONTENT", { read: 1, total: 2 }),
      at("READY", { session: { id: "s1" } }),
    );
    const seen: string[] = [];
    const session = await followStart(
      async () => at("LAUNCHING"),
      progress,
      (p) => seen.push(p.phase),
      sleep,
    );
    expect(session).toEqual({ id: "s1" });
    expect(seen).toEqual(["LAUNCHING", "CORE", "CONTENT", "READY"]);
    expect(sleeps).toEqual([250, 250, 250]);
  });

  it("is done at once when the start is ready as it begins", async () => {
    const { progress, sleep } = polls();
    await expect(
      followStart(
        async () => at("READY", { session: { id: "s2" } }),
        progress,
        () => {},
        sleep,
      ),
    ).resolves.toEqual({
      id: "s2",
    });
    expect(progress).not.toHaveBeenCalled();
  });

  it("fails with the server's error when the start fails", async () => {
    const { progress, sleep } = polls(at("FAILED", { error: "the core crashed" }));
    await expect(
      followStart(
        async () => at("LAUNCHING"),
        progress,
        () => {},
        sleep,
      ),
    ).rejects.toThrow("the core crashed");
  });

  it("rides out a poll or two that fail, but not the server gone", async () => {
    // One lost request must not end a start that is going well; a server that stays away must
    // not leave the bar polling for ever.
    const ok = polls(new Error("offline"), new Error("offline"), at("READY", { session: { id: "s3" } }));
    await expect(
      followStart(
        async () => at("CORE"),
        ok.progress,
        () => {},
        ok.sleep,
      ),
    ).resolves.toEqual({ id: "s3" });
    const gone = polls(new Error("offline"), new Error("offline"), new Error("offline"));
    await expect(
      followStart(
        async () => at("CORE"),
        gone.progress,
        () => {},
        gone.sleep,
      ),
    ).rejects.toThrow("offline");
  });

  it("fails when the start cannot begin", async () => {
    const { progress, sleep } = polls();
    await expect(
      followStart(
        async () => Promise.reject(new Error("no such game")),
        progress,
        () => {},
        sleep,
      ),
    ).rejects.toThrow("no such game");
  });
});
