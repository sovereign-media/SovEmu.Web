// One WebRTC connection to a game session, as SovEmu's docs/GAMEPLAY.md describes it: receive-only
// video and audio, the unordered, no-retransmit `input` channel (the controller state and its
// acks) and the ordered, reliable `control` channel (pause, facts and stats out; the link check
// and the pipeline in). Signalling is one exchange of the complete offer (non-trickle) for the
// worker's answer: the `sessionOffer` mutation, passed to `connect` as `signal`. The offer is
// made and its candidates gathered (`prepare`) while the game still loads.

import type { InputReading, InputState } from "./input";
import { LatencyMeter } from "./latency";
import { type QualityNotice, qualityNotice } from "./pipeline";
import {
  type Analog,
  analogEqual,
  CENTRED,
  type ClientFacts,
  type ClientStats,
  CONTROL_CHANNEL,
  decodeAck,
  decodeControl,
  encodeControllerState,
  encodeFacts,
  encodePause,
  encodeStats,
  INPUT_CHANNEL,
  type Link,
  type Loading,
  type Pipeline,
} from "./protocol";
import { startTicker } from "./ticker";

/** Send the state at least this often even when nothing changed: the channel drops lost packets. */
export const HEARTBEAT_MS = 100;
/** A change goes {@link RESENDS} more times, this far apart, with the same `seq`. */
export const RESEND_MS = 16;
const RESENDS = 2;
/**
 * How often the controllers are read and a change sent, on a clock of its own: animation frames
 * would add half a frame on average (more when the page is busy), and stop in a hidden tab.
 */
export const POLL_MS = 4;
/** An input event older than this is not the state's time: the send is. */
const EVENT_AGE_MS = 100;
/** Input round trips this long or longer are not measurements (a clock jump, a tab asleep). */
const MAX_INPUT_RTT_MS = 10_000;
/** Input round trips kept. */
const INPUT_RTTS = 60;
const ICE_GATHER_TIMEOUT_MS = 1500;

/** The low 32 bits of a millisecond time, as the wire carries it. */
const ms32 = (ms: number) => Math.floor(ms) >>> 0;

/**
 * Resolves once `pc` has gathered its ICE candidates (or after a moment, with what it has): the
 * server answers an offer once, so the offer must carry them all (no trickle).
 */
export function iceGathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") resolve();
    });
    setTimeout(resolve, ICE_GATHER_TIMEOUT_MS);
  });
}

/** An ICE server as the API gives it (`GameSession.iceServers`). */
export interface ApiIceServer {
  urls: readonly string[];
  username?: string | null;
  credential?: string | null;
}

/** The API's ICE servers as `RTCIceServer`s: a missing username or credential is left out, not `"null"`. */
export function rtcIceServers(servers: readonly ApiIceServer[]): RTCIceServer[] {
  return servers.map((s) => ({
    urls: [...s.urls],
    ...(s.username != null && { username: s.username }),
    ...(s.credential != null && { credential: s.credential }),
  }));
}

/**
 * The input round trip an ack measures, in ms: from the state's `clientTimeMs` to `now`, modulo
 * 2³². Null for one of {@link MAX_INPUT_RTT_MS} or more, which is no measurement.
 */
export function inputRoundTrip(now: number, clientTimeMs: number): number | null {
  const age = (ms32(now) - clientTimeMs) >>> 0;
  return age >= MAX_INPUT_RTT_MS ? null : age;
}

/** What the controllers hold, as the state sender reads it: an input reading's parts. */
export type ControllerReading = Pick<InputReading, "ports" | "hotkeys" | "analog" | "eventAt">;

const NOTHING_HELD: ControllerReading = {
  ports: [0],
  hotkeys: { fastForward: false, rewind: false },
  analog: [CENTRED],
  eventAt: 0,
};

/**
 * The controller state on the `input` channel (`0x10`), read every tick: a new state on every
 * change, sent {@link RESENDS} more times {@link RESEND_MS} apart with the same `seq`, and a
 * heartbeat every {@link HEARTBEAT_MS}. Every packet is the whole state, so a lost one is
 * replaced by the next. Sticks go only while one is off centre (without them, they are centred).
 */
export class StateSender {
  private seq: number;
  /** The last state sent, as a comparable key ("" before any, so the first tick sends). */
  private sent = "";
  private packet: ArrayBuffer | null = null;
  private lastSend = Number.NEGATIVE_INFINITY;
  private resends = 0;
  private nextResend = 0;

  constructor(
    private readonly send: (packet: ArrayBuffer) => void,
    firstSeq = 0,
  ) {
    this.seq = firstSeq >>> 0;
  }

  /** One tick at `now` (performance.now()): `reading` is what is held, null for nothing. */
  tick(reading: ControllerReading | null, now: number) {
    const r = reading ?? NOTHING_HELD;
    const analog: Analog[] | undefined = r.analog.some((a) => !analogEqual(a, CENTRED)) ? r.analog : undefined;
    const key = [
      r.ports.join(","),
      Number(r.hotkeys.fastForward),
      Number(r.hotkeys.rewind),
      analog?.map((a) => [a.lx, a.ly, a.rx, a.ry, a.l2, a.r2].join(",")).join(";") ?? "",
    ].join("|");
    const changed = key !== this.sent;
    if (changed || now - this.lastSend >= HEARTBEAT_MS) {
      this.seq = (this.seq + 1) >>> 0;
      // The time of the input event that made the change, when recent: what the ack's round
      // trip and button to frame are measured from. A heartbeat's is its own.
      const eventAt = changed && reading && now - r.eventAt < EVENT_AGE_MS ? Math.min(r.eventAt, now) : now;
      this.packet = encodeControllerState({
        seq: this.seq,
        clientTimeMs: ms32(eventAt),
        fastForward: r.hotkeys.fastForward,
        rewind: r.hotkeys.rewind,
        buttons: r.ports,
        analog,
      });
      this.send(this.packet);
      this.sent = key;
      this.lastSend = now;
      this.resends = changed ? RESENDS : 0;
      this.nextResend = now + RESEND_MS;
      return;
    }
    if (this.resends > 0 && this.packet && now >= this.nextResend) {
      this.send(this.packet);
      this.resends -= 1;
      this.nextResend = now + RESEND_MS;
    }
  }
}

/**
 * One read of the controllers, every {@link POLL_MS}: opens the menu on the menu combo's press
 * (`InputReading.menu` going from let go to held), then sends the state, nothing held while
 * suspended (asked after the menu opens, so the press that opened it sends nothing) or hidden.
 */
export class InputPoller {
  private menuHeld = false;

  constructor(
    private readonly reader: Pick<InputState, "read">,
    private readonly sender: Pick<StateSender, "tick">,
  ) {}

  poll(now: number, hidden: boolean, suspended: () => boolean, onMenu: () => void) {
    // A hidden tab holds nothing pressed (a key let go there is never heard). Read while
    // suspended too, so a combo still held when the menu closes does not open it again.
    const reading = hidden ? null : this.reader.read();
    const menu = reading?.menu ?? false;
    if (menu && !this.menuHeld && !suspended()) onMenu();
    this.menuHeld = menu;
    this.sender.tick(suspended() ? null : reading, now);
  }
}

export type SessionState = RTCPeerConnectionState | "idle";

export interface SessionEvents {
  /** The connection's state; `connected` only once both channels are open too. */
  onState?: (state: SessionState) => void;
  /** The worker told of a change in the stream's quality (`notice`): what to show (`qualityNotice`). */
  onQuality?: (notice: QualityNotice) => void;
  /** How the check of the connection before the stream starts goes (`link`, #243). */
  onLink?: (link: Link) => void;
  /** The loading bar, from the connection check to the first picture (`loading`). */
  onLoading?: (loading: Loading) => void;
  /** The menu combo or guide was pressed on a gamepad: open the menu (and set `suspended`). */
  onMenu?: () => void;
}

export interface SessionOptions {
  /** STUN/TURN servers for this game (`GameSession.iceServers`). */
  iceServers?: RTCIceServer[];
}

export class Session {
  readonly pc: RTCPeerConnection;
  /** The video and audio receivers, whose own stats the overlay and the worker's stats read. */
  readonly videoReceiver: RTCRtpReceiver;
  readonly audioReceiver: RTCRtpReceiver;
  /** Recent input round trips (send -> server applies on a frame -> ack), in ms. */
  readonly inputRtts: number[] = [];
  /** Button to frame, measured from acks and the frames shown after them. */
  readonly latency = new LatencyMeter();
  /** How the worker makes the stream, as it last said (null until it has). */
  pipeline: Pipeline | null = null;
  /** The check of the connection before the stream starts, as the worker last said (null until it has). */
  link: Link | null = null;
  private input: RTCDataChannel;
  private control: RTCDataChannel;
  private poller: InputPoller;
  /** The pause the worker was last told of: none until told, so the game runs. */
  private sentPause = false;
  /** The facts to tell the worker, and the last told (as sent). */
  private facts: ClientFacts = {};
  private sentFacts = "";
  private lastState: SessionState | null = null;
  /** The offer, made and gathered once (`prepare`). */
  private offer: Promise<string> | null = null;
  private closed = false;
  private frameCallback = 0;
  private stopTicker: () => void = () => {};

  /** While true, the controller state is withheld (a menu is open): nothing is pressed, and the game is paused. */
  suspended = false;

  constructor(
    private readonly video: HTMLVideoElement,
    reader: InputState,
    /** What the connection tells its owner: may be set once it is known, before `connect`. */
    public events: SessionEvents = {},
    options: SessionOptions = {},
  ) {
    // One transport for everything (str0m answers bundled only): gathering, and any TURN
    // allocation, happens once rather than per media section, inside the non-trickle wait.
    this.pc = new RTCPeerConnection({
      iceServers: options.iceServers ?? [],
      bundlePolicy: "max-bundle",
      rtcpMuxPolicy: "require",
    });
    this.videoReceiver = this.pc.addTransceiver("video", { direction: "recvonly" }).receiver;
    this.audioReceiver = this.pc.addTransceiver("audio", { direction: "recvonly" }).receiver;
    // Both channels before the offer, so it carries them. A new connection numbers its states
    // afresh from anywhere: the worker takes the first it sees.
    this.input = this.pc.createDataChannel(INPUT_CHANNEL, { ordered: false, maxRetransmits: 0 });
    this.input.binaryType = "arraybuffer";
    this.input.onmessage = (e) => this.onInput(e.data);
    this.input.onopen = () => this.reportState();
    // A channel that closes while the peer connection stays up is a failed connection.
    this.input.onclose = () => this.channelClosed();
    this.control = this.pc.createDataChannel(CONTROL_CHANNEL);
    this.control.onmessage = (e) => this.onControl(e.data);
    this.control.onopen = () => {
      // A new connection starts unpaused: a menu already open pauses it again.
      if (this.suspended) {
        this.control.send(encodePause(true));
        this.sentPause = true;
      }
      this.sendFacts();
      this.reportState();
    };
    this.control.onclose = () => this.channelClosed();
    this.poller = new InputPoller(reader, new StateSender((packet) => this.input.send(packet)));

    const stream = new MediaStream();
    video.srcObject = stream;
    // Each frame as it reaches the screen (its presentation time, on performance.now()'s clock
    // like the inputs' times), for the measured latency. Browsers without the callback (older
    // Firefox) just measure nothing.
    if (video.requestVideoFrameCallback) {
      const shown: VideoFrameRequestCallback = (now, frame) => {
        this.latency.frameShown(frame.presentationTime ?? now, frame.receiveTime);
        this.frameCallback = video.requestVideoFrameCallback(shown);
      };
      this.frameCallback = video.requestVideoFrameCallback(shown);
    }
    this.pc.ontrack = (e) => {
      // Ask for the smallest jitter buffer the browser allows: latency over smoothness.
      const receiver = e.receiver as RTCRtpReceiver & { jitterBufferTarget?: number; playoutDelayHint?: number };
      try {
        receiver.jitterBufferTarget = 0;
      } catch {
        /* unsupported */
      }
      try {
        receiver.playoutDelayHint = 0;
      } catch {
        /* unsupported */
      }
      stream.addTrack(e.track);
    };
    this.pc.onconnectionstatechange = () => this.reportState();
  }

  /** Makes the offer and gathers its candidates, once: the SDP to send. */
  prepare(): Promise<string> {
    this.offer ??= (async () => {
      await this.pc.setLocalDescription(await this.pc.createOffer());
      await iceGathered(this.pc);
      return this.pc.localDescription?.sdp ?? "";
    })();
    return this.offer;
  }

  /** Sends the offer (`prepare`) through `signal`, which returns the worker's answer, and plays. */
  async connect(signal: (offer: string) => Promise<string>): Promise<void> {
    const answer = await signal(await this.prepare());
    await this.pc.setRemoteDescription({ type: "answer", sdp: answer });
    this.video.play().catch(() => {
      /* needs a user gesture; Connect is one */
    });
    // A worker's clock, which keeps going in a hidden tab; resends and heartbeats are timed by it.
    this.stopTicker = startTicker(POLL_MS, () => this.send());
  }

  close(): void {
    this.closed = true;
    this.stopTicker();
    this.video.cancelVideoFrameCallback?.(this.frameCallback);
    this.pc.close();
  }

  /**
   * Sends this client's view of the stream to the worker (see `encodeStats`); skipped while the
   * control channel still holds an earlier message, so stats never queue behind a slow link.
   */
  sendStats(stats: ClientStats) {
    if (this.control.readyState === "open" && this.control.bufferedAmount === 0) {
      this.control.send(encodeStats(stats));
    }
  }

  /** What this client knows of its own end (its decoder): told once known, and again if it changes. */
  setFacts(facts: ClientFacts) {
    this.facts = facts;
    this.sendFacts();
  }

  private sendFacts() {
    if (this.control.readyState !== "open" || !Object.values(this.facts).some((v) => v !== undefined)) return;
    const message = encodeFacts(this.facts);
    if (message === this.sentFacts) return;
    this.control.send(message);
    this.sentFacts = message;
  }

  private channelClosed() {
    if (this.closed || this.pc.connectionState === "closed") return;
    this.lastState = "failed";
    this.events.onState?.("failed");
  }

  /** Connected: the peer connection, and both channels open. */
  private reportState() {
    const pc = this.pc.connectionState;
    const open = this.input.readyState === "open" && this.control.readyState === "open";
    const state: SessionState = pc === "connected" && !open ? "connecting" : pc;
    if (state === this.lastState) return;
    this.lastState = state;
    this.events.onState?.(state);
  }

  /** Every {@link POLL_MS}: send the input state if it changed, a resend or the heartbeat is due. */
  private send() {
    if (this.input.readyState === "open") {
      this.poller.poll(
        performance.now(),
        document.hidden,
        () => this.suspended,
        () => this.events.onMenu?.(),
      );
    }
    // The in-game menu pauses the game on the control channel, when it changes.
    if (this.control.readyState === "open" && this.suspended !== this.sentPause) {
      this.control.send(encodePause(this.suspended));
      this.sentPause = this.suspended;
    }
  }

  private onInput(data: unknown) {
    if (!(data instanceof ArrayBuffer)) return;
    const ack = decodeAck(data);
    if (!ack) return;
    // The ack echoes the low 32 bits of the state's time; put back the high ones from now.
    const now = performance.now();
    const age = inputRoundTrip(now, ack.clientTimeMs);
    if (age === null) return;
    this.latency.acked(now - age, now);
    this.inputRtts.push(age);
    if (this.inputRtts.length > INPUT_RTTS) this.inputRtts.shift();
  }

  private onControl(data: unknown) {
    if (typeof data !== "string") return;
    const message = decodeControl(data);
    if (message?.type === "link") {
      this.link = message.link;
      this.events.onLink?.(message.link);
    } else if (message?.type === "pipeline") {
      this.pipeline = message.pipeline;
    } else if (message?.type === "loading") {
      this.events.onLoading?.(message.loading);
    } else if (message?.type === "notice") {
      this.events.onQuality?.(qualityNotice(message.notice));
    }
  }
}
