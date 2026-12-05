import { describe, expect, it } from "vitest";
import {
  type Analog,
  bit,
  type ControllerState,
  decodeAck,
  decodeControl,
  decodeControllerState,
  encodeControllerState,
  encodeFacts,
  encodePause,
  encodeStats,
} from "./protocol";
// A byte-for-byte copy of SovEmu's SovEmu.Backend/SovEmu.Protocol/vectors.json: replace it, never edit it.
import VECTORS_JSON from "./protocol-vectors.json?raw";

type Vectors = {
  controller_state: {
    name: string;
    message: {
      seq: number;
      client_time_ms: number;
      fast_forward: boolean;
      rewind: boolean;
      buttons: number[];
      analog?: number[][];
    };
    hex: string;
  }[];
  state_ack: { name: string; message: { seq: number; client_time_ms: number; frame: number }; hex: string }[];
  control_in: { name: string; json: string }[];
  control_out: { name: string; json: string }[];
};
const VECTORS = JSON.parse(VECTORS_JSON) as Vectors;

const bytes = (hex: string) =>
  new Uint8Array(
    hex
      .replace(/\s+/g, "")
      .match(/../g)
      ?.map((h) => parseInt(h, 16)) ?? [],
  );
const hexOf = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

const state = (m: Vectors["controller_state"][number]["message"]): ControllerState => ({
  seq: m.seq,
  clientTimeMs: m.client_time_ms,
  fastForward: m.fast_forward,
  rewind: m.rewind,
  buttons: m.buttons,
  ...(m.analog && {
    analog: m.analog.map(([lx, ly, rx, ry, l2, r2]): Analog => ({ lx, ly, rx, ry, l2, r2 })),
  }),
});

describe("the controller state, 0x10", () => {
  it("has a case for every field the vectors exercise", () => {
    // Guards the loops below against passing over an empty or misread file.
    expect(VECTORS.controller_state.length).toBeGreaterThanOrEqual(3);
    expect(VECTORS.controller_state.some((c) => c.message.analog)).toBe(true);
  });

  it.each(VECTORS.controller_state.map((c) => [c.name, c] as const))("encodes %s as SovEmu.Protocol does", (_, c) => {
    // The worker reads these bytes: a field one byte off would press the wrong buttons.
    expect(hexOf(encodeControllerState(state(c.message)))).toBe(c.hex.replace(/\s+/g, ""));
  });

  it.each(VECTORS.controller_state.map((c) => [c.name, c] as const))("decodes %s back to its message", (_, c) => {
    expect(decodeControllerState(bytes(c.hex).buffer)).toEqual(state(c.message));
  });

  it("caps ports at four, wraps the sequence and clamps sticks rather than wrapping them", () => {
    const encoded = encodeControllerState({
      seq: 2 ** 32 + 1,
      clientTimeMs: 0,
      fastForward: false,
      rewind: false,
      buttons: [1, 2, 3, 4, 5],
      analog: [{ lx: 40000, ly: -40000, rx: 0, ry: 0, l2: 0, r2: 0 }],
    });
    const decoded = decodeControllerState(encoded);
    expect(decoded?.seq).toBe(1);
    expect(decoded?.buttons).toEqual([1, 2, 3, 4]);
    // A port without sticks given goes centred, never as stray bytes.
    expect(decoded?.analog?.[0]).toMatchObject({ lx: 32767, ly: -32768 });
    expect(decoded?.analog?.[3]).toEqual({ lx: 0, ly: 0, rx: 0, ry: 0, l2: 0, r2: 0 });
  });

  it("sends one port when there is none, since the worker refuses zero ports", () => {
    const encoded = new Uint8Array(
      encodeControllerState({ seq: 1, clientTimeMs: 0, fastForward: false, rewind: false, buttons: [] }),
    );
    expect(encoded[10]).toBe(1);
  });

  it("numbers buttons as libretro does", () => {
    expect(bit("B")).toBe(1);
    expect(bit("START")).toBe(1 << 3);
    expect(bit("A")).toBe(1 << 8);
  });
});

describe("the ack, 0x90", () => {
  it.each(VECTORS.state_ack.map((c) => [c.name, c] as const))("decodes %s as SovEmu.Protocol encodes it", (_, c) => {
    expect(decodeAck(bytes(c.hex).buffer)).toEqual({
      seq: c.message.seq,
      clientTimeMs: c.message.client_time_ms,
      frame: c.message.frame,
    });
  });

  it("refuses anything else on the input channel", () => {
    // Revision 1's ack, `0x81`, is not this client's to read any more.
    expect(decodeAck(new Uint8Array([0x81, 1, 1, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0]).buffer)).toBeNull();
    // Cut short: the ack is 13 bytes, its emulated frame included.
    expect(decodeAck(new Uint8Array([0x90, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]).buffer)).toBeNull();
  });
});

describe("the control channel, client to worker", () => {
  const vector = (name: string) => {
    const c = VECTORS.control_in.find((v) => v.name === name);
    expect(c, name).toBeDefined();
    return c?.json ?? "";
  };

  it("writes pause, facts and stats exactly as the vectors", () => {
    expect(encodePause(true)).toBe(vector("pause"));
    const facts = JSON.parse(vector("facts"));
    expect(encodeFacts(facts)).toBe(vector("facts"));
    const stats = JSON.parse(vector("stats"));
    expect(encodeStats(stats)).toBe(vector("stats"));
  });

  it("leaves the facts and the client's name out of stats", () => {
    // They moved to `facts` and to the offer: a stats message is only the stream's numbers,
    // whatever the object it is made from also carries.
    const stats = { fps: 60, decoder: "ExternalDecoder", client: "web", game_mode: true } as Parameters<
      typeof encodeStats
    >[0];
    expect(JSON.parse(encodeStats(stats))).toEqual({ type: "stats", fps: 60 });
  });

  it("leaves out what is not known, rather than sending null or NaN", () => {
    expect(encodeStats({ fps: Number.NaN, kbps: undefined, jitter_ms: 1.25 })).toBe('{"type":"stats","jitter_ms":1.3}');
    expect(encodeFacts({ decoder: "ExternalDecoder" })).toBe('{"type":"facts","decoder":"ExternalDecoder"}');
  });
});

describe("the control channel, worker to client", () => {
  const vector = (name: string) => VECTORS.control_out.find((v) => v.name === name)?.json ?? "";

  it("reads a check still running", () => {
    expect(decodeControl(vector("link, probing"))).toEqual({
      type: "link",
      link: {
        state: "probing",
        elapsedMs: 400,
        budgetMs: 2000,
        path: "direct",
        clientEnd: "nat",
        serverEnd: "public",
        estimateKbps: 3000,
        startKbps: 0,
        rttMs: null,
        stoppedBy: "",
      },
    });
  });

  it("reads the check's result", () => {
    expect(decodeControl(vector("link, done"))).toEqual({
      type: "link",
      link: {
        state: "done",
        elapsedMs: 1250,
        budgetMs: 2000,
        path: "relay-udp",
        clientEnd: "relay",
        serverEnd: "relay",
        estimateKbps: 9000,
        startKbps: 6500,
        rttMs: 18.5,
        stoppedBy: "steady",
      },
    });
  });

  it("reads the pipeline, a missing renderer as none", () => {
    expect(decodeControl(vector("pipeline"))).toEqual({
      type: "pipeline",
      pipeline: {
        renderer: null,
        rendererSoftware: false,
        video: {
          codec: "vp9",
          encoder: "libvpx",
          hardware: false,
          fallbacks: [],
          width: 256,
          height: 224,
          fps: 60.0988,
          kbps: 5000,
          limitedBy: "",
          estimateKbps: 9000,
        },
        audio: { codec: "opus", sourceHz: 32040.5, kbps: 128 },
        runAhead: 0,
      },
    });
  });

  it("reads the loading bar the worker works out", () => {
    expect(decodeControl(vector("loading, booting"))).toEqual({
      type: "loading",
      loading: { stage: "booting", fraction: 0.98, label: "Starting the game", detail: "4 s" },
    });
    // A bar out of range is held to it rather than drawn past either end.
    const wild = decodeControl('{"type":"loading","stage":"checking","fraction":1.7,"label":"x"}');
    expect(wild?.type === "loading" && wild.loading).toEqual({
      stage: "checking",
      fraction: 1,
      label: "x",
      detail: "",
    });
  });

  it("reads the connection test's verdict as the server words it", () => {
    expect(decodeControl(vector("test_result"))).toEqual({
      type: "test_result",
      result: {
        level: "limited",
        line: "Games will play here, at a lower picture quality: they would start at 6.5 Mbit/s, of the 12.5 Mbit/s this server sends at most.",
      },
    });
    // Nothing to show: no verdict.
    expect(decodeControl('{"type":"test_result","level":"good"}')).toBeNull();
  });

  it("reads a notice as the worker words it", () => {
    expect(decodeControl(vector("notice"))).toEqual({
      type: "notice",
      notice: { kind: "slow_connection", line: "Slow connection. Playing at a lower quality." },
    });
    // Nothing to show: not a notice.
    expect(decodeControl('{"type":"notice","kind":"slow_connection"}')).toBeNull();
  });

  it("ignores a type it does not know, and anything that is not a JSON object", () => {
    // A newer worker may say more: a client must carry on, not fail.
    const unknown = vector("unknown type");
    expect(unknown).not.toBe("");
    expect(decodeControl(unknown)).toBeNull();
    expect(decodeControl("[1]")).toBeNull();
    expect(decodeControl("{not json")).toBeNull();
    expect(decodeControl(`{"type":"link","pad":"${"x".repeat(17 * 1024)}"}`)).toBeNull();
  });

  it("tolerates missing and unknown keys", () => {
    const sparse = decodeControl('{"type":"pipeline","video":{"codec":"vp9","newer":1},"later":true}');
    expect(sparse?.type === "pipeline" && sparse.pipeline.video.codec).toBe("vp9");
    expect(sparse?.type === "pipeline" && sparse.pipeline.video.fallbacks).toEqual([]);
  });
});
