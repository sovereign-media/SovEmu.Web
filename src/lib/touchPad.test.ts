// SovEmu.Android's TouchPadTest, case for case, and the layouts its TouchLayout gives.

import { describe, expect, it } from "vitest";
import type { ButtonName } from "./protocol";
import { TOUCH, TouchFingers, type TouchGeometry, touchGeometry, touchLayout } from "./touchPad";

// A phone held sideways: 916 by 412.
const nes = touchGeometry(touchLayout("nes", null), 916, 412);
const snes = touchGeometry(touchLayout("snes", null), 916, 412);
const at = (g: TouchGeometry, b: ButtonName) => g.buttons.find((s) => s.key.button === b)!.rect;
const centre = (r: { x: number; y: number; w: number; h: number }) => [r.x + r.w / 2, r.y + r.h / 2] as const;
const set = (...b: ButtonName[]) => new Set(b);

describe("touch controls", () => {
  it("lays out each system's own buttons, labelled as the server says", () => {
    // The controls were one Super Nintendo pad for every system: a NES game showed X, Y, L and R.
    const psx = touchLayout("psx", [
      { button: "X", label: "Triangle" },
      { button: "B", label: "Cross" },
      { button: "L2", label: "L2" },
      { button: "L", label: "L1" },
      { button: "START", label: "Start" },
    ]);
    expect(psx.face.map((f) => f.key.label)).toEqual(["Triangle", "Cross"]);
    expect(psx.left.map((k) => k.label)).toEqual(["L2", "L1"]);
    expect(psx.meta.map((k) => k.label)).toEqual(["Start"]);
    // Before the labels load, the template's buttons show their RetroPad names.
    expect(touchLayout("nes", null).face.map((f) => f.key.label)).toEqual(["B", "A"]);
    expect(touchLayout("unknown", null).left.map((k) => k.button)).toEqual(["L2", "L"]);
  });

  it("puts the clusters in the bottom corners and the shoulders in the top ones", () => {
    // Padded in from the edges, the clusters sat where a thumb on a held phone does not rest.
    expect(snes.dpad).toEqual({ x: 28, y: 412 - 22 - 156, w: 156, h: 156 });
    const a = at(snes, "A");
    expect(a.x + a.w).toBe(916 - 28);
    const b = at(snes, "B");
    expect(b.y + b.h).toBe(412 - 22);
    expect(at(snes, "L")).toEqual({ x: 28, y: 16, w: 96, h: 40 });
    expect(at(snes, "R").x).toBe(916 - 28 - 96);
    const select = at(snes, "SELECT");
    const start = at(snes, "START");
    expect((select.x + start.x + start.w) / 2).toBeCloseTo(916 / 2);
  });

  it("lets go of a button the finger slides off, and presses the one it slides onto", () => {
    // A press used to stay on the button it started on, held in the game wherever the finger went.
    const fingers = new TouchFingers(nes);
    const [bx, by] = centre(at(nes, "B"));
    const [ax, ay] = centre(at(nes, "A"));
    expect(fingers.down(1, bx, by)).toEqual(set("B"));
    expect(fingers.move(1, bx, at(nes, "B").y - 60)).toEqual(set());
    expect(fingers.move(1, ax, ay)).toEqual(set("A"));
    expect(fingers.up(1)).toEqual(set());
  });

  it("presses both when a touch lands in the gap between two buttons in a row", () => {
    // Games ask for B and A together; a thumb across the gap is how a player does it.
    const fingers = new TouchFingers(nes);
    const b = at(nes, "B");
    const gap = b.x + b.w + (TOUCH.STEP - TOUCH.FACE) / 2;
    expect(fingers.down(1, gap, b.y + b.h / 2)).toEqual(set("B", "A"));
  });

  it("reads eight directions from the thumb's angle on the D-pad, and none in its centre", () => {
    // Four separate arrows could never press a diagonal.
    const fingers = new TouchFingers(snes);
    const [cx, cy] = centre(snes.dpad);
    expect(fingers.down(1, cx + 5, cy)).toEqual(set());
    expect(fingers.move(1, cx, cy - 50)).toEqual(set("UP"));
    expect(fingers.move(1, cx + 40, cy - 40)).toEqual(set("UP", "RIGHT"));
    expect(fingers.move(1, cx + 50, cy)).toEqual(set("RIGHT"));
    expect(fingers.move(1, cx - 40, cy + 40)).toEqual(set("DOWN", "LEFT"));
  });

  it("keeps a thumb that rolls off the D-pad steering it until it lifts", () => {
    // A thumb drifts past the cross while playing: it must not drop the direction, or press a button there.
    const fingers = new TouchFingers(snes);
    const [cx, cy] = centre(snes.dpad);
    fingers.down(1, cx + 50, cy);
    expect(fingers.move(1, cx + 200, cy + 10)).toEqual(set("RIGHT"));
    expect(fingers.up(1)).toEqual(set());
  });

  it("holds each thumb's buttons, and keeps one's when the other lifts", () => {
    // Running (a direction) while jumping (a button) is two thumbs at once.
    const fingers = new TouchFingers(snes);
    const [cx, cy] = centre(snes.dpad);
    const [yx, yy] = centre(at(snes, "Y"));
    fingers.down(1, cx - 50, cy);
    expect(fingers.down(2, yx, yy)).toEqual(set("LEFT", "Y"));
    expect(fingers.up(1)).toEqual(set("Y"));
    expect(fingers.clear()).toEqual(set());
  });
});
