// The gameplay contract's messages (SovEmu's docs/GAMEPLAY.md, revision 2), mirroring
// SovEmu.Protocol (`src/controller.rs`, `src/control.rs`) byte for byte. protocol.test.ts checks
// them against `protocol-vectors.json`, a copy of SovEmu.Protocol's `vectors.json`; change both
// together.
//
// Two DataChannels: `input` (unordered, no retransmits) carries the controller state `0x10` and
// its ack `0x90`, binary and little-endian; `control` (ordered, reliable) carries JSON text, one
// object per message with its kind in `type`.

export const INPUT_CHANNEL = "input";
export const CONTROL_CHANNEL = "control";
export const MAX_PORTS = 4;
/** The longest control message read: 16 KiB. */
const MAX_CONTROL_LEN = 16 * 1024;

const TYPE_STATE = 0x10;
const TYPE_STATE_ACK = 0x90;
/** The flags byte of `0x10`. */
const FAST_FORWARD = 1;
const REWIND = 2;
const ANALOG = 4;
/** `0x10` up to the buttons: type, seq, client time, flags, port count. */
const STATE_HEADER = 11;
/** Six i16 per port. */
const ANALOG_PORT = 12;
const STATE_ACK_LEN = 13;

/** RetroPad button ids (libretro RETRO_DEVICE_ID_JOYPAD_*): bit n of a port's state. */
export const Button = {
  B: 0,
  Y: 1,
  SELECT: 2,
  START: 3,
  UP: 4,
  DOWN: 5,
  LEFT: 6,
  RIGHT: 7,
  A: 8,
  X: 9,
  L: 10,
  R: 11,
  L2: 12,
  R2: 13,
  L3: 14,
  R3: 15,
} as const;
export type ButtonName = keyof typeof Button;

export const bit = (name: ButtonName): number => 1 << Button[name];

/** The emulator's own controls, held like buttons. */
export interface Hotkeys {
  fastForward: boolean;
  rewind: boolean;
}

/** One port's analog controls: sticks −32768..32767 (x right, y down), triggers 0..32767. */
export interface Analog {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  l2: number;
  r2: number;
}

export const CENTRED: Analog = { lx: 0, ly: 0, rx: 0, ry: 0, l2: 0, r2: 0 };

export const analogEqual = (a: Analog, b: Analog) =>
  a.lx === b.lx && a.ly === b.ly && a.rx === b.rx && a.ry === b.ry && a.l2 === b.l2 && a.r2 === b.r2;

/**
 * The whole state of the controllers, `0x10`: every port's buttons, the hotkeys and, when given,
 * every port's sticks (left out, they are centred). A lost packet is replaced by the next.
 */
export interface ControllerState extends Hotkeys {
  /** Up by one for each new state or heartbeat, wrapping; a resend keeps its number. */
  seq: number;
  /** A monotonic clock in ms, modulo 2³²: the worker echoes it in the ack. */
  clientTimeMs: number;
  /** Button state per port, ports 0..n (1 to 4). */
  buttons: number[];
  /** Sticks and triggers per port, one per port in `buttons`. */
  analog?: Analog[];
}

const clampI16 = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v)));

export function encodeControllerState(s: ControllerState): ArrayBuffer {
  const buttons = (s.buttons.length ? s.buttons : [0]).slice(0, MAX_PORTS);
  const n = buttons.length;
  const buf = new ArrayBuffer(STATE_HEADER + 2 * n + (s.analog ? ANALOG_PORT * n : 0));
  const view = new DataView(buf);
  view.setUint8(0, TYPE_STATE);
  view.setUint32(1, s.seq >>> 0, true);
  view.setUint32(5, s.clientTimeMs >>> 0, true);
  view.setUint8(9, (s.fastForward ? FAST_FORWARD : 0) | (s.rewind ? REWIND : 0) | (s.analog ? ANALOG : 0));
  view.setUint8(10, n);
  buttons.forEach((state, i) => {
    view.setUint16(STATE_HEADER + 2 * i, state & 0xffff, true);
  });
  if (s.analog) {
    const at = STATE_HEADER + 2 * n;
    for (let i = 0; i < n; i++) {
      const a = s.analog[i] ?? CENTRED;
      [a.lx, a.ly, a.rx, a.ry, a.l2, a.r2].forEach((v, j) => {
        view.setInt16(at + ANALOG_PORT * i + 2 * j, clampI16(v), true);
      });
    }
  }
  return buf;
}

/** Reads a controller state (the worker's side; here for the tests), or null for anything else. */
export function decodeControllerState(data: ArrayBuffer): ControllerState | null {
  if (data.byteLength < STATE_HEADER) return null;
  const view = new DataView(data);
  if (view.getUint8(0) !== TYPE_STATE) return null;
  const flags = view.getUint8(9);
  const n = view.getUint8(10);
  if (n === 0 || n > MAX_PORTS) return null;
  const analog = (flags & ANALOG) !== 0;
  if (data.byteLength < STATE_HEADER + 2 * n + (analog ? ANALOG_PORT * n : 0)) return null;
  const buttons = Array.from({ length: n }, (_, i) => view.getUint16(STATE_HEADER + 2 * i, true));
  const state: ControllerState = {
    seq: view.getUint32(1, true),
    clientTimeMs: view.getUint32(5, true),
    fastForward: (flags & FAST_FORWARD) !== 0,
    rewind: (flags & REWIND) !== 0,
    buttons,
  };
  if (analog) {
    const at = STATE_HEADER + 2 * n;
    state.analog = Array.from({ length: n }, (_, i) => {
      const v = (j: number) => view.getInt16(at + ANALOG_PORT * i + 2 * j, true);
      return { lx: v(0), ly: v(1), rx: v(2), ry: v(3), l2: v(4), r2: v(5) };
    });
  }
  return state;
}

/** The worker took the state `seq` into a frame whose video follows (`0x90`). */
export interface StateAck {
  seq: number;
  /** The state's `clientTimeMs`, echoed. */
  clientTimeMs: number;
  /**
   * The emulated frame that took it. It counts emulated frames, which run ahead of the frames
   * shown while fast-forwarding or running ahead; this client does not use it.
   */
  frame: number;
}

/** Decodes an ack, or returns null for anything else. */
export function decodeAck(data: ArrayBuffer): StateAck | null {
  if (data.byteLength < STATE_ACK_LEN) return null;
  const view = new DataView(data);
  if (view.getUint8(0) !== TYPE_STATE_ACK) return null;
  return { seq: view.getUint32(1, true), clientTimeMs: view.getUint32(5, true), frame: view.getUint32(9, true) };
}

// --- The control channel

/**
 * The client's view of the stream, sent once a second while playing (the stats overlay's
 * numbers, whether or not it is open): the worker lowers the video bitrate for a client that
 * is not keeping up (`fps`, `frames_dropped`, `decode_ms`) and logs the client's view beside
 * its own. Times in ms, rates in kbit/s; every key is optional. What rarely changes goes as
 * {@link ClientFacts}, and the client's name with the offer.
 */
export interface ClientStats {
  fps?: number;
  /** Video frames dropped since the stream began (getStats' `framesDropped`). */
  frames_dropped?: number;
  decode_ms?: number;
  net_rtt_ms?: number;
  packets_lost?: number;
  jitter_ms?: number;
  kbps?: number;
  width?: number;
  height?: number;
  input_rtt_p50_ms?: number;
  input_rtt_p95_ms?: number;
  /** Button to frame, measured (`latency.ts`). */
  input_to_frame_ms?: number;
  estimate_ms?: number;
}

/** The order of the contract's table (and of the shared vectors). */
const STATS_KEYS: (keyof ClientStats)[] = [
  "fps",
  "frames_dropped",
  "decode_ms",
  "net_rtt_ms",
  "packets_lost",
  "jitter_ms",
  "kbps",
  "width",
  "height",
  "input_rtt_p50_ms",
  "input_rtt_p95_ms",
  "input_to_frame_ms",
  "estimate_ms",
];

/**
 * What the client knows of its own end, sent once known and again if it changes. A browser
 * knows only its decoder (getStats' `decoderImplementation`), and not always that.
 */
export interface ClientFacts {
  decoder?: string;
  low_latency_decode?: boolean;
  game_mode?: boolean;
  wifi_lock?: boolean;
}

const FACTS_KEYS: (keyof ClientFacts)[] = ["decoder", "low_latency_decode", "game_mode", "wifi_lock"];

/** `type` first, then the known values of `keys` (unknown and non-finite ones left out). */
function controlJson<T extends object>(type: string, values: T, keys: (keyof T)[]): string {
  const known: Record<string, unknown> = { type };
  for (const key of keys) {
    const v = values[key];
    if (v === undefined || v === null || (typeof v === "number" && !Number.isFinite(v))) continue;
    known[key as string] = typeof v === "number" ? Math.round(v * 10) / 10 : v;
  }
  return JSON.stringify(known);
}

/** `pause`: the in-game menu is open, so the game holds still, until `false` or the channel closes. */
export const encodePause = (paused: boolean): string => JSON.stringify({ type: "pause", paused });

export const encodeFacts = (facts: ClientFacts): string => controlJson("facts", facts, FACTS_KEYS);

/** `stats`: only the stream's numbers, whatever else the object carries. */
export const encodeStats = (stats: ClientStats): string => controlJson("stats", stats, STATS_KEYS);

/**
 * How the worker makes the stream (`pipeline`, sent when the stream starts and when any of it
 * changes): what draws the picture, the video codec and encoder (and any it fell back from,
 * with why), the audio, and run-ahead. `Pipeline` in SovEmu.Protocol; every key may be missing.
 */
export interface Pipeline {
  /** The OpenGL renderer a 3D core draws with; null for a core that draws on the CPU. */
  renderer: string | null;
  /** The renderer is the software one (llvmpipe). */
  rendererSoftware: boolean;
  video: {
    codec: string;
    encoder: string;
    hardware: boolean;
    fallbacks: { encoder: string; reason: string }[];
    width: number;
    height: number;
    fps: number;
    /**
     * The video bitrate as last told to the player, kbit/s (the worker sends a `notice` when
     * it moves). 0: unknown.
     */
    kbps: number;
    /** What held it down when it last fell: `connection`, `client`, or empty. */
    limitedBy: string;
    /** The send-bandwidth estimate now, kbit/s, video and audio (0: unknown). */
    estimateKbps: number;
  };
  audio: { codec: string; sourceHz: number; kbps: number };
  runAhead: number;
}

/**
 * The check of the player's connection before a game starts (`link`, #243): while `state` is
 * `probing` no video is sent and the loading bar shows "Checking your connection"; once `done`
 * the stream starts at `startKbps`. Sent again when the connection moves. How the player is
 * connected is the worker's to say (`path`, `clientEnd`, `serverEnd`), never this client's guess
 * from its candidate stats (SovEmu#393).
 */
export interface Link {
  state: "probing" | "done" | "";
  elapsedMs: number;
  budgetMs: number;
  /** `lan`, `direct`, `relay-udp` or `relay-tcp`; empty while unknown. */
  path: string;
  /** Whose address this client's end is: `host`, `nat` (its router's) or `relay`. */
  clientEnd: string;
  /** Whose address the server's end is: `host`, `public` (its router's) or `relay`. */
  serverEnd: string;
  estimateKbps: number;
  startKbps: number;
  rttMs: number | null;
  /** `ceiling`, `steady`, `trouble`, `budget`, `unavailable` or `off`; empty while probing. */
  stoppedBy: string;
}

/** A message from the worker on the control channel this client reads. */
/**
 * The loading bar from the connection check to the first picture (`loading`, SovEmu's
 * docs/GAMEPLAY.md "The loading bar"): worked out by the worker, shown as it comes.
 */
export interface Loading {
  /** `checking`, `booting`, `continuing` or `playing`; another from a newer worker as it came. */
  stage: string;
  /** 0 to 1 along the whole start. */
  fraction: number;
  label: string;
  /** The seconds waited, or empty. */
  detail: string;
}

/** A change of the stream's quality worth telling the player of (`notice`). */
export interface Notice {
  /** `slow_connection`, `device_behind`, `connection_improved` or `higher_quality`: picks the icon. */
  kind: string;
  /** What to show, as the worker words it. */
  line: string;
}

/**
 * The connection test's verdict (`test_result`, SovEmu's docs/GAMEPLAY.md section 9): what the
 * check found means for a game, as the server judges it. Shown as it is; `level` picks the icon
 * and nothing else.
 */
export interface TestResult {
  /** `good`, `limited` or `slow`; another from a newer server as it came. */
  level: string;
  line: string;
}

export type ControlOut =
  | { type: "link"; link: Link }
  | { type: "pipeline"; pipeline: Pipeline }
  | { type: "loading"; loading: Loading }
  | { type: "notice"; notice: Notice }
  | { type: "test_result"; result: TestResult };

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function toLink(l: Record<string, unknown>): Link {
  const state = str(l.state);
  return {
    state: state === "probing" || state === "done" ? state : "",
    elapsedMs: num(l.elapsed_ms),
    budgetMs: num(l.budget_ms),
    path: str(l.path),
    clientEnd: str(l.client_end),
    serverEnd: str(l.server_end),
    estimateKbps: num(l.estimate_kbps),
    startKbps: num(l.start_kbps),
    rttMs: typeof l.rtt_ms === "number" && Number.isFinite(l.rtt_ms) ? l.rtt_ms : null,
    stoppedBy: str(l.stopped_by),
  };
}

function toPipeline(p: Record<string, unknown>): Pipeline {
  const video = obj(p.video);
  const audio = obj(p.audio);
  return {
    renderer: typeof p.renderer === "string" ? p.renderer : null,
    rendererSoftware: p.renderer_software === true,
    video: {
      codec: str(video.codec),
      encoder: str(video.encoder),
      hardware: video.hardware === true,
      fallbacks: (Array.isArray(video.fallbacks) ? video.fallbacks : []).map((f) => ({
        encoder: str(obj(f).encoder),
        reason: str(obj(f).reason),
      })),
      width: num(video.width),
      height: num(video.height),
      fps: num(video.fps),
      kbps: num(video.kbps),
      limitedBy: str(video.limited_by),
      estimateKbps: num(video.estimate_kbps),
    },
    audio: { codec: str(audio.codec), sourceHz: num(audio.source_hz), kbps: num(audio.kbps) },
    runAhead: num(p.run_ahead),
  };
}

/** Decodes a control message from the worker, or returns null for one of a kind this client does not read. */
export function decodeControl(text: string): ControlOut | null {
  if (typeof text !== "string" || text.length > MAX_CONTROL_LEN) return null;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const message = json as Record<string, unknown>;
  if (message.type === "link") return { type: "link", link: toLink(message) };
  if (message.type === "pipeline") return { type: "pipeline", pipeline: toPipeline(message) };
  if (message.type === "loading") {
    const fraction = Math.max(0, Math.min(1, num(message.fraction)));
    return {
      type: "loading",
      loading: { stage: str(message.stage), fraction, label: str(message.label), detail: str(message.detail) },
    };
  }
  if (message.type === "notice") {
    const line = str(message.line);
    // A notice with nothing to say is not shown.
    return line ? { type: "notice", notice: { kind: str(message.kind), line } } : null;
  }
  if (message.type === "test_result") {
    const line = str(message.line);
    return line ? { type: "test_result", result: { level: str(message.level), line } } : null;
  }
  return null;
}
