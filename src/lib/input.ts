// Keyboard and gamepads as RetroPad state per player, plus the emulator hotkeys.
//
// Each controller is recognised by model (src/lib/controllers.ts, docs/CONTROLLERS.md) and
// drives its own player in the order controllers connect; the keyboard is player 1. Mappings
// are the user's, per model, saved on the server and shared with the apps; a model without one
// uses the defaults. Hotkeys follow console frontends: on a keyboard, hold Tab to fast-forward
// and Backspace to rewind; on a gamepad, hold SELECT with R (fast-forward) or L (rewind), and
// SELECT+START (or the guide button) opens the menu, read after mapping, and those buttons are
// kept from the game while the combo is held.
import { reportClientEvent } from "./clientEvents";
import {
  Capture,
  type ControllerInfo,
  defaultMapping,
  GUIDE,
  identify,
  KEYBOARD,
  leftStickBound,
  type Mapping,
  PAD_INPUTS,
  Players,
  RESERVED_KEYS,
  readHotkeys,
  stickInputs,
  toMapping,
} from "./controllers";
import { touchOnlyDevice } from "./modality";
import { type Analog, type ButtonName, bit, CENTRED, type Hotkeys, MAX_PORTS } from "./protocol";

const STICK_THRESHOLD = 0.5;
const FAST_FORWARD_KEY = "Tab";
const REWIND_KEY = "Backspace";
/** Stick travel ignored around the centre: worn sticks rest a little off it. */
const DEADZONE = 0.15;
/** Standard gamepad trigger buttons, whose `value` is the analog trigger. */
const PAD_L2 = 6;
const PAD_R2 = 7;
/** The standard gamepad's Home/guide button, which opens the menu. */
const PAD_GUIDE = 16;

/** A gamepad axis (−1..1) as a libretro stick value, with the dead zone taken out. */
export function axisToStick(v: number): number {
  const magnitude = Math.abs(v);
  if (magnitude < DEADZONE) return 0;
  const scaled = (magnitude - DEADZONE) / (1 - DEADZONE);
  return Math.sign(v) * Math.round(Math.min(1, scaled) * 32767);
}

/** A trigger (0..1) as a libretro analog button value. */
export const triggerValue = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 32767);

/** A mapping as the server lists it (docs/CONTROLLERS.md, "Mappings"). */
export interface ServerMapping {
  controller: string;
  system?: string | null;
  source: string;
  bindings: { input: string; button: string }[];
}

export interface InputReading {
  /** RetroPad state per port, from port 0 to the highest port in use. */
  ports: number[];
  hotkeys: Hotkeys;
  /** Sticks and triggers per port, as long as `ports`. */
  analog: Analog[];
  /**
   * When the newest input event happened, on `performance.now()`'s clock (a key's `timeStamp`,
   * a gamepad's `timestamp`, a touch as it came); 0 before any. The state's time on the wire.
   */
  eventAt: number;
  /** The menu combo (SELECT+START after mapping) or a guide button is held on some gamepad. */
  menu: boolean;
}

/** A connected input device, for the controls menu. */
export interface Device {
  /** `keyboard`, or `pad:<Gamepad.index>`: this connection, not the model. */
  key: string;
  info: ControllerInfo;
  port: number;
}

/** A gamepad's state through its mapping: the RetroPad bits it holds. */
export function padState(pressed: (i: number) => boolean, mapping: Mapping): number {
  let state = 0;
  PAD_INPUTS.forEach((input, i) => {
    const button = mapping[input];
    if (button && pressed(i)) state |= bit(button);
  });
  return state;
}

/**
 * Whether the player needs on-screen controls: a touch screen and nothing else to play with, the
 * Android app's rule (`touchControlsWanted`). A browser cannot list keyboards, so one counts as
 * attached once a key that plays the game has been pressed.
 */
export function touchControlsWanted(touchscreen: boolean, gamepads: number, keyboardUsed: boolean): boolean {
  return touchscreen && gamepads === 0 && !keyboardUsed;
}

export class InputState {
  /**
   * The game reads analog sticks (a 3D system): the left stick moves the stick, not the D-pad.
   * Otherwise the left stick doubles as a D-pad, as it does in 2D frontends.
   */
  analogSticks = false;
  /** The user's saved mappings by controller ID; anything missing uses the defaults. */
  private saved = new Map<string, Mapping>();
  private entries = new Map<string, ServerMapping>();
  /** Gamepads' players; the keyboard does not take a slot, so the first pad is player 1 too. */
  private players = new Players<string>();
  private keyboardPort = 0;
  private known = new Map<string, ControllerInfo>();
  private held = new Set<string>();
  /** The on-screen controls' buttons held, player 1's as on Android (added to the keyboard's). */
  private touched = 0;
  /** Buttons pressed since the last read: a tap shorter than a frame still reaches the game. */
  private tapped = 0;
  /** Keys pressed since the last read, as `tapped`: a key let go before the read still plays. */
  private keysTapped = new Set<string>();
  /** Each gamepad's last state, by `Gamepad.index`, to tell when it changed (`eventAt`). */
  private padsLast = new Map<number, string>();
  /** A key that plays the game has been pressed: there is a keyboard to play with. */
  keyboardUsed = false;
  /** When the newest key or touch came (`InputReading.eventAt`). */
  private keyAt = 0;

  /** Removes the listeners: the player screen is gone, but the page (and window) stay. */
  private listening = new AbortController();

  constructor(target: Window = window) {
    const signal = this.listening.signal;
    target.addEventListener("keydown", (e) => this.onKey(e, true), { signal });
    target.addEventListener("keyup", (e) => this.onKey(e, false), { signal });
    target.addEventListener(
      "blur",
      () => {
        this.held.clear();
        this.keysTapped.clear();
        this.touched = 0;
        this.tapped = 0;
      },
      { signal },
    );
    target.addEventListener("gamepadconnected", (e) => this.players.join(`pad:${e.gamepad.index}`), { signal });
    target.addEventListener("gamepaddisconnected", (e) => this.players.leave(`pad:${e.gamepad.index}`), { signal });
    // Pads already connected (a reload) join in slot order.
    for (const pad of this.pads()) this.players.join(`pad:${pad.index}`);
  }

  /** Stops listening to the keyboard and gamepads. */
  dispose() {
    this.listening.abort();
  }

  /** The mappings in force on this game's system, as the server lists them. */
  setMappings<M extends ServerMapping>(mappings: M[]) {
    this.entries = new Map(mappings.map((m) => [m.controller, m]));
    this.saved = new Map(mappings.map((m) => [m.controller, toMapping(m.bindings)]));
  }

  /** The server's entry in force for a controller model (with its source), or null. */
  inForce(controller: string): ServerMapping | null {
    return this.entries.get(controller) ?? null;
  }

  /** The mapping in force for a controller model: the server's, else the built-in defaults. */
  mapping(controller: string): Mapping {
    return this.saved.get(controller) ?? defaultMapping(controller);
  }

  /** A gamepad's model, from its `Gamepad.id` (cached: read() runs every few milliseconds). */
  private identify(pad: Pick<Gamepad, "id" | "mapping">): ControllerInfo {
    let info = this.known.get(pad.id);
    if (!info) {
      this.known.set(pad.id, (info = identify(pad.id)));
      // A model docs/CONTROLLERS.md does not know yet: worth adding. A pad the browser does not
      // give the standard layout has its buttons in its own order, so the positional defaults
      // are wrong for it until the player remaps it (remapping reads the same positions).
      if (info.id.startsWith("pad:") || pad.mapping !== "standard")
        reportClientEvent(
          "CONTROLLER_UNKNOWN",
          `${pad.id} → ${info.id} (${info.family})${pad.mapping === "standard" ? "" : `, mapping "${pad.mapping}"`}`,
        );
    }
    return info;
  }

  private pads(): Gamepad[] {
    return (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter((p): p is Gamepad => !!p);
  }

  /**
   * The keyboard and every connected gamepad, with their players. A device with only a touch
   * screen lists its keyboard once a key has been pressed: a page cannot see whether one is
   * attached, and a tablet with none would otherwise show one.
   */
  devices(): Device[] {
    const pads = this.pads().map((pad) => {
      const key = `pad:${pad.index}`;
      return { key, info: this.identify(pad), port: this.players.join(key) };
    });
    const keyboard = { id: KEYBOARD, name: "Keyboard", family: "generic" as const };
    if (touchOnlyDevice() && !this.keyboardUsed) return pads;
    return [{ key: KEYBOARD, info: keyboard, port: this.keyboardPort }, ...pads];
  }

  setPort(device: string, port: number) {
    if (device === KEYBOARD) this.keyboardPort = Math.max(0, Math.min(MAX_PORTS - 1, port));
    else this.players.set(device, port);
  }

  private onKey(e: KeyboardEvent, down: boolean) {
    const relevant = e.code in this.mapping(KEYBOARD) || e.code === FAST_FORWARD_KEY || e.code === REWIND_KEY;
    if (!relevant) return;
    this.keyboardUsed = true;
    // A held key's repeats change nothing: the state's time stays that of the press.
    if (!e.repeat) this.keyAt = Math.max(this.keyAt, e.timeStamp);
    if (down) {
      this.held.add(e.code);
      this.keysTapped.add(e.code);
    } else this.held.delete(e.code);
    e.preventDefault();
  }

  /** An on-screen button pressed (true) or let go, for player 1. */
  touch(button: ButtonName, down: boolean) {
    this.touched = down ? this.touched | bit(button) : this.touched & ~bit(button);
    this.keyAt = performance.now();
    if (down) this.tapped |= bit(button);
  }

  /** The current state of every player. */
  read(): InputReading {
    const ports = new Array<number>(MAX_PORTS).fill(0);
    const analog: Analog[] = Array.from({ length: MAX_PORTS }, () => ({ ...CENTRED }));
    const hotkeys: Hotkeys = { fastForward: this.held.has(FAST_FORWARD_KEY), rewind: this.held.has(REWIND_KEY) };
    let used = 0;

    const keys = this.mapping(KEYBOARD);
    const keyboardPort = this.keyboardPort;
    for (const code of [...this.held, ...this.keysTapped]) {
      const name = keys[code];
      if (name) ports[keyboardPort] |= bit(name);
    }
    this.keysTapped.clear();
    used = Math.max(used, keyboardPort);
    ports[0] |= this.touched | this.tapped;
    this.tapped = 0;

    const analogSet = new Set<number>();
    let eventAt = this.keyAt;
    let menu = false;
    const present = new Set<number>();
    for (const pad of this.pads()) {
      present.add(pad.index);
      const port = this.players.join(`pad:${pad.index}`);
      const pressed = (i: number) => !!pad.buttons[i]?.pressed;
      const mapping = this.mapping(this.identify(pad).id);
      const read = readHotkeys(padState(pressed, mapping));
      hotkeys.fastForward ||= read.fastForward;
      hotkeys.rewind ||= read.rewind;
      // Guide is button 16 only in the standard layout; elsewhere it could be any button.
      const guide = pad.mapping === "standard" && pressed(PAD_GUIDE);
      menu ||= read.menu || guide;
      let state = read.state;
      const [lx = 0, ly = 0, rx = 0, ry = 0] = pad.axes;
      const sticks: Analog = {
        lx: axisToStick(lx),
        ly: axisToStick(ly),
        rx: axisToStick(rx),
        ry: axisToStick(ry),
        l2: triggerValue(pad.buttons[PAD_L2]?.value ?? 0),
        r2: triggerValue(pad.buttons[PAD_R2]?.value ?? 0),
      };
      if (!analogSet.has(port)) {
        analogSet.add(port);
        analog[port] = sticks;
      }
      const [ax = 0, ay = 0, bx = 0, by = 0] = pad.axes;
      for (const input of stickInputs(ax, ay, bx, by, STICK_THRESHOLD)) {
        const button = mapping[input];
        if (button) state |= bit(button);
      }
      if (!this.analogSticks && !leftStickBound(mapping)) {
        const [x = 0, y = 0] = pad.axes;
        if (x < -STICK_THRESHOLD) state |= bit("LEFT");
        if (x > STICK_THRESHOLD) state |= bit("RIGHT");
        if (y < -STICK_THRESHOLD) state |= bit("UP");
        if (y > STICK_THRESHOLD) state |= bit("DOWN");
      }
      ports[port] |= state;
      used = Math.max(used, port);
      // The state's time is that of a pad whose state changed: an idle pad's timestamp moves too
      // (a stick resting a little off centre), and would make the change look newer than it is.
      const seen = [state, read.fastForward, read.rewind, read.menu || guide, ...Object.values(sticks)].join();
      if (this.padsLast.get(pad.index) !== seen) eventAt = Math.max(eventAt, pad.timestamp ?? 0);
      this.padsLast.set(pad.index, seen);
    }
    for (const index of this.padsLast.keys()) if (!present.has(index)) this.padsLast.delete(index);
    return { ports: ports.slice(0, used + 1), hotkeys, analog: analog.slice(0, used + 1), eventAt, menu };
  }
}

/** The input that goes back in this client's menus (src/lib/nav.ts): the bottom face button. */
const MENU_BACK = "south";
const ESCAPE = "Escape";

/**
 * Resolves with the next input on one device, for remapping (docs/CONTROLLERS.md,
 * "Remapping"): a `KeyboardEvent.code` on the keyboard (not the hotkeys), else a positional
 * input name on that gamepad; null when cancelled. Tapping Back (Escape on the keyboard)
 * cancels and holding it binds it; guide and a long wait cancel. On a gamepad, Escape cancels.
 */
export function captureInput(device: string): Promise<string | null> {
  return new Promise((resolve) => {
    const index = device.startsWith("pad:") ? Number(device.slice(4)) : null;
    const pad = () => (index === null ? null : (navigator.getGamepads?.()[index] ?? null));
    const keys = new Set<string>();
    const held = (): Set<string> => {
      if (index === null) return new Set(keys);
      const now = new Set<string>();
      const p = pad();
      p?.buttons.forEach((b, i) => {
        if (!b.pressed) return;
        if (i < PAD_INPUTS.length) now.add(PAD_INPUTS[i]);
        else if (i === PAD_INPUTS.length) now.add(GUIDE);
      });
      if (p) {
        const [lx = 0, ly = 0, rx = 0, ry = 0] = p.axes;
        for (const input of stickInputs(lx, ly, rx, ry)) now.add(input);
      }
      return now;
    };
    const capture = new Capture(index === null ? ESCAPE : MENU_BACK, held(), performance.now());
    let raf = 0;
    const done = (result: string | null) => {
      cancelAnimationFrame(raf);
      removeEventListener("keydown", onKey, true);
      removeEventListener("keyup", onKey, true);
      resolve(result);
    };
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === "keydown" && e.code === ESCAPE && index !== null) return done(null);
      if (index !== null || RESERVED_KEYS.includes(e.code)) return;
      if (e.type === "keydown") keys.add(e.code);
      else keys.delete(e.code);
    };
    addEventListener("keydown", onKey, true);
    addEventListener("keyup", onKey, true);
    const poll = () => {
      const result = capture.update(held(), performance.now());
      if (result !== undefined) return done(result);
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
  });
}
