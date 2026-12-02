import { describe, expect, it, vi } from "vitest";
import {
  describeConnecting,
  describeLoading,
  ForwardOnly,
  followStart,
  loadingBackground,
  newStartId,
  RECONNECT_REFILL_MS,
  reconnectsUsed,
  type StartStatus,
  startView,
} from "./launch";
import { decodeControl, type Loading } from "./protocol";

const status = (over: Partial<StartStatus> = {}): StartStatus => ({
  phase: "CONTENT",
  fraction: 0.5,
  label: "Loading the game",
  detail: "32 of 64 MB · 5 s",
  ...over,
});

describe("the loading bar before the game is ready", () => {
  it("shows the server's bar as it is, with no arithmetic of its own", () => {
    // Every client shows the server's numbers and words (GAMEPLAY.md, "The loading bar"): a
    // phase this client has never heard of (PATCH, once) still shows right.
    expect(startView(status())).toEqual({ label: "Loading the game", detail: "32 of 64 MB · 5 s", fraction: 0.5 });
    expect(startView(status({ phase: "PATCH", fraction: 0.2, label: "Applying the patch", detail: "" }))).toEqual({
      label: "Applying the patch",
      detail: "",
      fraction: 0.2,
    });
    const failed = status({ phase: "FAILED", fraction: 0, label: "Could not start", detail: "no core installed" });
    expect(startView(failed)).toEqual({ label: "Could not start", detail: "no core installed", fraction: 0 });
  });

  it("never moves backwards", () => {
    // A stage can report less than the one before (the check starts again from ready's 0.85,
    // under the client's connecting stretch): the bar holds rather than jumping back.
    const bar = new ForwardOnly();
    expect(bar.next(0.5)).toBe(0.5);
    expect(bar.next(0.3)).toBe(0.5);
    expect(bar.next(2)).toBe(1);
  });

  it("makes ids the server accepts", () => {
    expect(newStartId()).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });
});

describe("connecting, the client's own stretch", () => {
  it("says it is connecting, or reconnecting, and the seconds after 3 s", () => {
    expect(describeConnecting(500)).toMatchObject({ label: "Connecting", detail: "" });
    expect(describeConnecting(4200).detail).toBe("4 s");
    expect(describeConnecting(500, 1).label).toBe("Reconnecting");
  });

  it("eases from 0.85 towards 0.88, most of the way in 3 s, never arriving", () => {
    // The spec's stretch: past 0.88 it would run into the worker's check, which starts at 0.85.
    expect(describeConnecting(0).fraction).toBeCloseTo(0.85);
    expect(describeConnecting(3000).fraction).toBeGreaterThan(0.865);
    expect(describeConnecting(600_000).fraction).toBeLessThanOrEqual(0.88);
  });
});

describe("the bar once connected", () => {
  const loading = (over: Partial<Loading> = {}): Loading => ({
    stage: "booting",
    fraction: 0.98,
    label: "Starting the game",
    detail: "4 s",
    ...over,
  });

  it("shows the worker's loading message as it comes", () => {
    // From the shared vector: what the worker sends is what the bar says.
    const message = decodeControl(
      '{"type":"loading","stage":"checking","fraction":0.91,"label":"Checking your connection","detail":""}',
    );
    expect(message?.type).toBe("loading");
    const l = message?.type === "loading" ? message.loading : loading();
    expect(describeLoading(l, 1000)).toEqual({ label: "Checking your connection", detail: "", fraction: 0.91 });
    expect(describeLoading(loading(), 4000)).toEqual({ label: "Starting the game", detail: "4 s", fraction: 0.98 });
  });

  it("adds how to leave a game that never draws, after 20 s", () => {
    expect(describeLoading(loading({ detail: "21 s" }), 21_000).detail).toBe(
      "21 s · still no picture: Escape opens the menu",
    );
    expect(describeLoading(loading({ detail: "" }), 21_000).detail).toBe("still no picture: Escape opens the menu");
    // Not while the connection is still being checked: there is no game to leave yet.
    expect(describeLoading(loading({ stage: "checking", detail: "" }), 21_000).detail).toBe("");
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
  type Status = StartStatus & { session?: { id: string } | null; iceServers?: string[] };
  const at = (phase: Status["phase"], over: Partial<Status> = {}): Status => ({
    phase,
    fraction: 0,
    label: "",
    detail: "",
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
      at("CONTENT", { fraction: 0.5 }),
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
