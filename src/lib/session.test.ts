import { afterEach, describe, expect, it, vi } from "vitest";
import type { InputReading } from "./input";
import { type Analog, bit, CENTRED, decodeControllerState } from "./protocol";
import {
  type ControllerReading,
  HEARTBEAT_MS,
  InputPoller,
  iceGathered,
  inputRoundTrip,
  POLL_MS,
  RESEND_MS,
  rtcIceServers,
  StateSender,
} from "./session";

/** A peer connection as far as gathering goes: its state, and the event that says it moved. */
function connection(state: RTCIceGatheringState) {
  const target = new EventTarget() as EventTarget & { iceGatheringState: RTCIceGatheringState };
  target.iceGatheringState = state;
  return {
    pc: target as unknown as RTCPeerConnection,
    finish() {
      target.iceGatheringState = "complete";
      target.dispatchEvent(new Event("icegatheringstatechange"));
    },
  };
}

describe("iceGathered", () => {
  afterEach(() => vi.useRealTimers());

  it("is done at once when gathering already is", async () => {
    await expect(iceGathered(connection("complete").pc)).resolves.toBeUndefined();
  });

  it("waits for gathering to finish, so the one offer carries every candidate", async () => {
    vi.useFakeTimers();
    const c = connection("gathering");
    let done = false;
    void iceGathered(c.pc).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(done).toBe(false);
    c.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
  });

  it("gives up waiting after 1.5 s and offers what it has", async () => {
    // A network with no STUN answer can gather for ever: the server answers one offer, so it
    // must go with what there is rather than never.
    vi.useFakeTimers();
    let done = false;
    void iceGathered(connection("gathering").pc).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(1499);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
  });
});

const reading = (over: Partial<ControllerReading> = {}): ControllerReading => ({
  ports: [0],
  hotkeys: { fastForward: false, rewind: false },
  analog: [CENTRED],
  eventAt: 0,
  ...over,
});

/** A sender and what it sent, decoded. */
function sender(firstSeq = 0) {
  const sent: NonNullable<ReturnType<typeof decodeControllerState>>[] = [];
  const s = new StateSender((packet) => {
    const decoded = decodeControllerState(packet);
    if (decoded) sent.push(decoded);
  }, firstSeq);
  return { s, sent };
}

/** Ticks `s` with `r` at every 16.7 ms display frame from `from` to `to`. */
function frames(s: StateSender, r: ControllerReading | null, from: number, to: number) {
  for (let t = from; t <= to; t += 1000 / 60) s.tick(r, t);
}

describe("StateSender", () => {
  it("sends a change at once, then twice more about 16 ms apart with the same seq", () => {
    // The input channel drops what it loses: the repeats make a press survive a lost packet
    // without waiting for the next heartbeat.
    const { s, sent } = sender();
    s.tick(reading(), 0);
    const a = reading({ ports: [1 << 8], eventAt: 990 });
    frames(s, a, 1000, 1050);
    const press = sent.filter((p) => p.buttons[0] === 1 << 8);
    expect(press).toHaveLength(3);
    expect(new Set(press.map((p) => p.seq)).size).toBe(1);
    expect(press[0].seq).toBe(sent[0].seq + 1);
  });

  it("stamps a change with its input event when recent, else with the send", () => {
    const { s, sent } = sender();
    s.tick(reading(), 0);
    s.tick(reading({ ports: [1], eventAt: 470 }), 500);
    expect(sent.at(-1)?.clientTimeMs).toBe(470);
    // An event 100 ms or more before the send is not this change's: a pad's timestamp can be
    // that of an older movement.
    s.tick(reading({ ports: [2], eventAt: 470 }), 600);
    expect(sent.at(-1)?.clientTimeMs).toBe(600);
  });

  it("sends a heartbeat every 100 ms with a new seq while nothing changes", () => {
    const { s, sent: all } = sender(41);
    frames(s, reading(), 0, 1000);
    // The first state (with its two repeats), then a heartbeat per 100 ms, each on the first
    // frame due, and not repeated: the next heartbeat replaces a lost one.
    const sent = all.filter((p, i) => i === 0 || p.seq !== all[i - 1].seq);
    expect(all.length - sent.length).toBe(2);
    expect(sent.length).toBeGreaterThanOrEqual(9);
    expect(sent.length).toBeLessThanOrEqual(11);
    expect(sent.map((p) => p.seq)).toEqual(sent.map((_, i) => 42 + i));
    for (let i = 1; i < sent.length; i++) {
      const gap = sent[i].clientTimeMs - sent[i - 1].clientTimeMs;
      expect(gap).toBeGreaterThanOrEqual(HEARTBEAT_MS - 1);
      expect(gap).toBeLessThanOrEqual(HEARTBEAT_MS + 1000 / 60 + 1);
    }
  });

  it("holds nothing and no hotkeys while there is no reading (the menu, a hidden tab)", () => {
    const { s, sent } = sender();
    s.tick(reading({ ports: [0xffff], hotkeys: { fastForward: true, rewind: true } }), 0);
    s.tick(null, 50);
    expect(sent.at(-1)).toMatchObject({ buttons: [0], fastForward: false, rewind: false });
    expect(sent.at(-1)?.analog).toBeUndefined();
  });

  it("sends sticks only while one is off centre, and a stick let go as centred", () => {
    const { s, sent } = sender();
    const tilted: Analog = { ...CENTRED, lx: 20000 };
    s.tick(reading({ analog: [tilted] }), 0);
    expect(sent.at(-1)?.analog).toEqual([tilted]);
    s.tick(reading(), 50);
    // Without sticks the worker centres them: the release is a change, sent as one.
    expect(sent).toHaveLength(2);
    expect(sent.at(-1)?.analog).toBeUndefined();
  });

  it("keeps going from a hidden tab's ticker alone", () => {
    // Animation frames stop in a hidden tab; the ticker's 16 ms ticks must still carry the
    // heartbeat, or the worker would let go of what it last saw held.
    const { s, sent } = sender();
    for (let t = 0; t <= 1000; t += RESEND_MS) s.tick(null, t);
    expect(sent.length).toBeGreaterThanOrEqual(9);
  });
});

describe("InputPoller", () => {
  /** A poller over a reader that returns `current()`, and what it sent. */
  function poller(current: () => Partial<InputReading>) {
    const { s, sent } = sender();
    const p = new InputPoller({ read: () => ({ ...reading(), menu: false, ...current() }) }, s);
    return { p, sent };
  }

  it("sends a change on the first poll after it, within a few milliseconds, not the next frame", () => {
    // Read once a frame, a press waited 8 ms on average (more when the page was busy) before
    // it was even sent.
    let held = 0;
    const { p, sent } = poller(() => ({ ports: [held] }));
    const never = () => false;
    for (let t = 0; t < 1001; t += POLL_MS) p.poll(t, false, never, () => {});
    held = bit("A");
    p.poll(1004, false, never, () => {});
    expect(sent.at(-1)?.buttons).toEqual([bit("A")]);
    expect(sent.at(-1)?.clientTimeMs).toBe(1004);
  });

  it("times a change's resends and the heartbeat by its own polls", () => {
    // Nothing else sends: the resends and heartbeat must come from these polls, whether or
    // not animation frames run (they stop in a hidden tab).
    const times: number[] = [];
    let now = 0;
    const s = new StateSender(() => times.push(now));
    const p = new InputPoller({ read: () => ({ ...reading({ ports: [bit("A")] }), menu: false }) }, s);
    for (now = 0; now <= 300; now += POLL_MS)
      p.poll(
        now,
        false,
        () => false,
        () => {},
      );
    // The change and its two resends 16 ms apart, then a heartbeat every 100 ms.
    expect(times).toEqual([0, 16, 32, 100, 200, 300]);
  });

  it("opens the menu once per press of the combo, and sends nothing held from that press on", () => {
    // The menu pauses the game: the poll that opens it must already send nothing held, or the
    // game would see a frame of whatever else the player held.
    let menu = false;
    let suspended = false;
    const onMenu = vi.fn(() => {
      suspended = true;
    });
    const { p, sent } = poller(() => ({ ports: [bit("B")], menu }));
    p.poll(0, false, () => suspended, onMenu);
    expect(sent.at(-1)?.buttons).toEqual([bit("B")]); // the precondition: B is sent while playing
    menu = true;
    p.poll(4, false, () => suspended, onMenu);
    p.poll(8, false, () => suspended, onMenu);
    expect(onMenu).toHaveBeenCalledTimes(1);
    expect(sent.at(-1)?.buttons).toEqual([0]);
    // Closed with the combo still held: it does not open again until pressed again.
    suspended = false;
    p.poll(12, false, () => suspended, onMenu);
    expect(onMenu).toHaveBeenCalledTimes(1);
    menu = false;
    p.poll(16, false, () => suspended, onMenu);
    menu = true;
    p.poll(20, false, () => suspended, onMenu);
    expect(onMenu).toHaveBeenCalledTimes(2);
  });

  it("holds nothing in a hidden tab, and reads no menu there", () => {
    const onMenu = vi.fn();
    const { p, sent } = poller(() => ({ ports: [bit("A")], menu: true }));
    p.poll(0, true, () => false, onMenu);
    expect(sent.at(-1)?.buttons).toEqual([0]);
    expect(onMenu).not.toHaveBeenCalled();
  });
});

describe("inputRoundTrip", () => {
  it("measures across the 32-bit wrap of the echoed time", () => {
    expect(inputRoundTrip(2 ** 32 + 5, 2 ** 32 - 15)).toBe(20);
    expect(inputRoundTrip(1030.7, 1000)).toBe(30);
  });

  it("ignores a round trip of 10 s or more", () => {
    // A tab asleep, or an ack for a state from before the clock jumped: not a measurement.
    expect(inputRoundTrip(20_000, 10_000)).toBeNull();
    expect(inputRoundTrip(19_999, 10_000)).toBe(9_999);
  });
});

describe("rtcIceServers", () => {
  it("leaves out a missing username and credential rather than sending them as text", () => {
    // RTCPeerConnection would turn a null credential into the string "null" and fail to
    // authenticate with the relay.
    expect(
      rtcIceServers([
        { urls: ["stun:example.org:3478"], username: null, credential: null },
        { urls: ["turn:example.org:3478"], username: "1700000000:u7", credential: "secret" },
      ]),
    ).toEqual([
      { urls: ["stun:example.org:3478"] },
      { urls: ["turn:example.org:3478"], username: "1700000000:u7", credential: "secret" },
    ]);
  });
});
