import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PAD, rebind } from "./controllers";
import { axisToStick, InputState, padState, touchControlsWanted, triggerValue } from "./input";
import { bit } from "./protocol";

describe("a gamepad through its mapping", () => {
  it("reads standard buttons by position", () => {
    const held = new Set([0, 12]); // south and D-pad up
    expect(padState((i) => held.has(i), DEFAULT_PAD)).toBe(bit("B") | bit("UP"));
  });

  it("follows a remap", () => {
    const swapped = rebind(rebind(DEFAULT_PAD, "east", "B"), "south", "A");
    expect(padState((i) => i === 0, swapped)).toBe(bit("A"));
    expect(padState((i) => i === 1, swapped)).toBe(bit("B"));
  });
});

describe("analog", () => {
  it("takes out the dead zone and scales to libretro's range", () => {
    expect(axisToStick(0.1)).toBe(0);
    expect(axisToStick(-0.1)).toBe(0);
    expect(axisToStick(1)).toBe(32767);
    expect(axisToStick(-1)).toBe(-32767);
    expect(Math.abs(axisToStick(0.575) - 16384)).toBeLessThanOrEqual(1); // half travel
    expect(axisToStick(1.2)).toBe(32767);
  });

  it("scales triggers", () => {
    expect(triggerValue(0)).toBe(0);
    expect(triggerValue(1)).toBe(32767);
    expect(triggerValue(-0.5)).toBe(0);
  });
});

describe("the on-screen controls", () => {
  it("show only on a touch screen with nothing else to play with", () => {
    // The Android app's rule: a phone with a pad or a keyboard plays with it, and buttons drawn
    // over the game would only hide the picture. A desktop never shows them.
    expect(touchControlsWanted(true, 0, false)).toBe(true);
    expect(touchControlsWanted(true, 1, false)).toBe(false);
    expect(touchControlsWanted(true, 0, true)).toBe(false);
    expect(touchControlsWanted(false, 0, false)).toBe(false);
  });

  it("drive player 1, and a button let go is no longer held", () => {
    // A button that stayed set after the finger lifted would hold it in the game for good.
    const input = new InputState(new EventTarget() as unknown as Window);
    input.touch("A", true);
    input.touch("LEFT", true);
    expect(input.read().ports[0]).toBe(bit("A") | bit("LEFT"));
    input.touch("A", false);
    expect(input.read().ports[0]).toBe(bit("LEFT"));
    input.dispose();
  });

  it("send a tap shorter than a frame once", () => {
    // Input is read once per animation frame: a press and release between two reads would
    // otherwise never be sent, and a quick tap on Start would do nothing.
    const input = new InputState(new EventTarget() as unknown as Window);
    input.touch("START", true);
    input.touch("START", false);
    expect(input.read().ports[0]).toBe(bit("START"));
    expect(input.read().ports[0]).toBe(0);
    input.dispose();
  });
});

/** A key event as `InputState` hears it. */
const key = (type: "keydown" | "keyup", code: string, timeStamp = 0, repeat = false) => {
  const e = Object.assign(new Event(type), { code, repeat });
  Object.defineProperty(e, "timeStamp", { value: timeStamp });
  return e;
};

/** A gamepad in the standard layout, an Xbox pad by default, with `held` buttons pressed. */
const pad = (over: Partial<Gamepad> & { held?: number[] } = {}): Gamepad => {
  const { held = [], ...rest } = over;
  return {
    id: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)",
    index: 0,
    mapping: "standard",
    connected: true,
    timestamp: 0,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), touched: false, value: 0 })),
    ...rest,
  } as unknown as Gamepad;
};

/** An `InputState` over the given pads (which a test may change between reads). */
function withPads(pads: Gamepad[]) {
  vi.stubGlobal("navigator", { getGamepads: () => pads });
  const target = new EventTarget();
  return { input: new InputState(target as unknown as Window), target, pads };
}

describe("the keyboard", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends a key pressed and let go between two reads once", () => {
    // The controllers are read every few milliseconds: a quicker tap would otherwise never be
    // sent, and the game would miss the press (docs/GAMEPLAY.md: every press seen is sent).
    const { input, target } = withPads([]);
    target.dispatchEvent(key("keydown", "KeyX"));
    target.dispatchEvent(key("keyup", "KeyX"));
    expect(input.read().ports[0]).toBe(bit("A"));
    expect(input.read().ports[0]).toBe(0);
    input.dispose();
  });

  it("times the state from the press, not a held key's repeats", () => {
    const { input, target } = withPads([]);
    target.dispatchEvent(key("keydown", "KeyX", 100));
    target.dispatchEvent(key("keydown", "KeyX", 600, true));
    expect(input.read().eventAt).toBe(100);
    input.dispose();
  });
});

describe("the gamepad menu", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is SELECT+START after mapping, kept from the game while held", () => {
    // The press that opens the menu must not reach the game as SELECT+START (a reset in many).
    const { input } = withPads([pad({ held: [8, 9, 0] })]);
    const r = input.read();
    expect(r.menu).toBe(true);
    expect(r.ports[0]).toBe(bit("B"));
    input.dispose();
  });

  it("follows the player's mapping, not the raw buttons", () => {
    // START moved to the north button: the raw select+start buttons are no longer the combo.
    const { input, pads } = withPads([pad({ held: [8, 3] })]);
    input.setMappings([
      {
        controller: "xbox",
        source: "USER",
        bindings: [
          { input: "select", button: "SELECT" },
          { input: "north", button: "START" },
          { input: "start", button: "X" },
        ],
      },
    ]);
    expect(input.read().menu).toBe(true);
    pads[0] = pad({ held: [8, 9] });
    const r = input.read();
    expect(r.menu).toBe(false);
    expect(r.ports[0]).toBe(bit("SELECT") | bit("X"));
    input.dispose();
  });

  it("opens from guide only where the pad has the standard layout", () => {
    // Button 16 is guide only in the standard layout; on another pad it is whatever that pad has.
    const { input, pads } = withPads([pad({ held: [16] })]);
    expect(input.read().menu).toBe(true);
    pads[0] = pad({ held: [16], mapping: "" as GamepadMappingType });
    expect(input.read().menu).toBe(false);
    input.dispose();
  });
});

describe("the state's time", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is that of the pad whose state changed, not of an idle pad whose timestamp moved", () => {
    // An idle pad's timestamp keeps moving (a stick resting inside the dead zone): taken as the
    // state's time, it would make the press look newer than it is and the latency shorter.
    const { input, pads } = withPads([pad({ index: 0, timestamp: 10 }), pad({ index: 1, timestamp: 10 })]);
    input.read();
    pads[0] = pad({ index: 0, timestamp: 50, held: [0] });
    pads[1] = pad({ index: 1, timestamp: 90, axes: [0.05, 0, 0, 0] });
    const r = input.read();
    expect(r.ports[0]).toBe(bit("B")); // the precondition: the press is read
    expect(r.eventAt).toBe(50);
    input.dispose();
  });
});
