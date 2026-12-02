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
  type Status = Parameters<typeof describeStart>[0] & { session?: { id: string } | null; iceServers?: string[] };
  const at = (phase: Status["phase"], over: Partial<Status> = {}): Status => ({
    phase,
    elapsedMs: 0,
    phaseMs: 0,
    ...over,
  });
  /** A request that was never answered (the network), and one the server answered with an error. */
  class NoAnswer extends Error {}
  const refused = (message: string) => new Error(message);
  /**
   * A start whose `beginSession` gives `first` and whose polls give `answers` in turn, on a
   * clock that each sleep moves on; with the statuses seen and the sleeps asked for.
   */
  const start = (first: Status | Error, ...answers: (Status | Error)[]) => {
    let clock = 0;
    const sleeps: number[] = [];
    const seen: Status[] = [];
    const reply = async (next: Status | Error | undefined) => {
      if (!next) throw new Error("asked once too often");
      if (next instanceof Error) throw next;
      return next;
    };
    const progress = vi.fn(async () => reply(answers.shift()));
    const run = () =>
      followStart({
        begin: () => reply(first),
        progress,
        onStatus: (p) => void seen.push(p),
        unanswered: (e) => e instanceof NoAnswer,
        sleep: async (ms) => {
          sleeps.push(ms);
          clock += ms;
        },
        now: () => clock,
      });
    return { run, progress, sleeps, seen };
  };

  it("begins, then polls every 250 ms until ready, with the session ready gives", async () => {
    // beginSession answers at once (with the ICE servers): the session comes only with READY.
    const s = start(
      at("LAUNCHING", { iceServers: ["stun:x"] }),
      at("CORE"),
      at("CONTENT", { read: 1, total: 2 }),
      at("READY", { session: { id: "s1" } }),
    );
    await expect(s.run()).resolves.toEqual({ id: "s1" });
    expect(s.seen.map((p) => p.phase)).toEqual(["LAUNCHING", "CORE", "CONTENT", "READY"]);
    expect(s.seen[0].iceServers).toEqual(["stun:x"]);
    expect(s.sleeps).toEqual([250, 250, 250]);
  });

  it("is done at once when the start is ready as it begins", async () => {
    const s = start(at("READY", { session: { id: "s2" } }));
    await expect(s.run()).resolves.toEqual({ id: "s2" });
    expect(s.progress).not.toHaveBeenCalled();
  });

  it("fails with the server's error when the start fails", async () => {
    const s = start(at("LAUNCHING"), at("FAILED", { error: "the core crashed" }));
    await expect(s.run()).rejects.toThrow("the core crashed");
  });

  it("ends when ready comes without a session: another start replaced the game", async () => {
    const s = start(at("LAUNCHING"), at("READY", { session: null }));
    await expect(s.run()).rejects.toThrow("another start replaced this game");
  });

  it("asks again when a poll gets no answer, for up to 60 s without one", async () => {
    // A moment without the network must not end a start that is going well; a server that
    // stays away must not leave the bar polling for ever (it forgets a start in a minute).
    const blips = start(
      at("CORE"),
      new NoAnswer("offline"),
      new NoAnswer("offline"),
      at("READY", { session: { id: "s3" } }),
    );
    await expect(blips.run()).resolves.toEqual({ id: "s3" });
    const gone = start(at("CORE"), ...Array.from({ length: 300 }, () => new NoAnswer("offline")));
    await expect(gone.run()).rejects.toThrow("offline");
    expect(gone.sleeps.reduce((a, b) => a + b, 0)).toBe(60_000);
  });

  it("follows a start whose beginSession answer was lost by polling it", async () => {
    // The game may have begun: polling tells, and finds its session.
    const s = start(new NoAnswer("timed out"), at("CONTENT"), at("READY", { session: { id: "s4" } }));
    await expect(s.run()).resolves.toEqual({ id: "s4" });
    // NOT_FOUND then means it never began: the start is over.
    const never = start(new NoAnswer("timed out"), refused("no such start"));
    await expect(never.run()).rejects.toThrow("no such start");
  });

  it("ends at an error the server answered, without asking again", async () => {
    const s = start(at("CORE"), refused("sign in first"), at("READY", { session: { id: "s5" } }));
    await expect(s.run()).rejects.toThrow("sign in first");
    expect(s.progress).toHaveBeenCalledTimes(1);
    await expect(start(refused("no such game")).run()).rejects.toThrow("no such game");
  });
});
