// The on-screen controls without React, as SovEmu.Android's TouchLayout.kt and TouchPad.kt (same
// templates, sizes and rules): each system's buttons placed as on its pad, where each control
// sits on the screen (CSS px, which a phone's browser keeps at its dp), and which buttons each
// finger holds as it moves. Which buttons a system has and their labels are the server's
// (`System.controls`, docs/CONTROLLERS.md); where each sits on a touch screen is this client's.

import type { ButtonName } from "./protocol";

/** One on-screen button: the RetroPad button it presses and the console's label for it. */
export interface TouchKey {
  button: ButtonName;
  label: string;
}

/** A system's controls: the face cluster (in button steps), the shoulders, and the centre row. */
export interface TouchLayout {
  face: { key: TouchKey; col: number; row: number }[];
  left: TouchKey[];
  right: TouchKey[];
  meta: TouchKey[];
}

type Template = { face: [ButtonName, number, number][]; left?: ButtonName[]; right?: ButtonName[] };

const ROW: Template = {
  face: [
    ["B", 0, 0],
    ["A", 1, 0],
  ],
};
const DIAGONAL: Template = {
  face: [
    ["B", 0, 0.5],
    ["A", 1, 0],
  ],
};
const DIAMOND: [ButtonName, number, number][] = [
  ["X", 1, 0],
  ["Y", 0, 1],
  ["A", 2, 1],
  ["B", 1, 2],
];
const SIX_ROWS: Template = {
  face: [
    ["L", 0, 0],
    ["X", 1, 0],
    ["R", 2, 0],
    ["Y", 0, 1],
    ["B", 1, 1],
    ["A", 2, 1],
  ],
};

const TEMPLATES: Record<string, Template> = {
  ...Object.fromEntries(["nes", "pcengine", "pcenginecd", "mastersystem", "sg1000", "atari7800"].map((s) => [s, ROW])),
  ...Object.fromEntries(["gb", "gbc", "gamegear", "ngp", "ngpc", "wswan", "wswanc", "lynx"].map((s) => [s, DIAGONAL])),
  gba: { face: DIAGONAL.face, left: ["L"], right: ["R"] },
  virtualboy: { face: DIAGONAL.face, left: ["L"], right: ["R"] },
  snes: { face: DIAMOND, left: ["L"], right: ["R"] },
  psx: { face: DIAMOND, left: ["L2", "L"], right: ["R2", "R"] },
  ps2: { face: DIAMOND, left: ["L2", "L"], right: ["R2", "R"] },
  dreamcast: { face: DIAMOND, left: ["L2"], right: ["R2"] },
  gamecube: { face: DIAMOND, left: ["L2"], right: ["R2", "R"] },
  megadrive: SIX_ROWS,
  segacd: SIX_ROWS,
  sega32x: SIX_ROWS,
  fbneo: {
    face: [
      ["Y", 0, 0],
      ["X", 1, 0],
      ["L", 2, 0],
      ["B", 0, 1],
      ["A", 1, 1],
      ["R", 2, 1],
    ],
  },
  // Four in an arc, rising to the right.
  neogeo: {
    face: [
      ["B", 0, 1],
      ["A", 1, 0.5],
      ["Y", 2, 0.15],
      ["X", 3, 0],
    ],
  },
  vectrex: {
    face: [
      ["A", 0, 0],
      ["B", 1, 0],
      ["X", 2, 0],
      ["Y", 3, 0],
    ],
  },
  atari2600: { face: [["B", 0, 0]] },
  // A over B, as the pad has them; Z is the trigger under the left hand.
  n64: {
    face: [
      ["Y", 0, 0],
      ["B", 1, 1],
    ],
    left: ["L", "L2"],
    right: ["R"],
  },
  intellivision: ROW,
  colecovision: ROW,
};

/** A system with no template of its own: a modern pad's. */
const GENERIC: Template = { face: DIAMOND, left: ["L2", "L"], right: ["R2", "R"] };
const D_PAD: ButtonName[] = ["UP", "DOWN", "LEFT", "RIGHT"];
const META_FIRST: ButtonName[] = ["SELECT", "START"];
const titled = (b: ButtonName) => b.charAt(0) + b.slice(1).toLowerCase();

/**
 * [system]'s touch layout. [buttons] are the system's own (the server's labels, in its order);
 * null until they have loaded, when the template's buttons show their RetroPad names. A button the
 * system has that its template does not place goes in the centre row.
 */
export function touchLayout(system: string, buttons: { button: ButtonName; label: string }[] | null): TouchLayout {
  const t = TEMPLATES[system] ?? GENERIC;
  const labels = new Map<ButtonName, string>(
    buttons
      ? buttons.map((b) => [b.button, b.label])
      : [...t.face.map((f) => f[0]), ...(t.left ?? []), ...(t.right ?? []), ...META_FIRST].map((b) => [b, titled(b)]),
  );
  const key = (b: ButtonName): TouchKey | null => {
    const label = labels.get(b);
    return label === undefined ? null : { button: b, label };
  };
  const face = t.face.flatMap(([b, col, row]) => {
    const k = key(b);
    return k ? [{ key: k, col, row }] : [];
  });
  const left = (t.left ?? []).flatMap((b) => key(b) ?? []);
  const right = (t.right ?? []).flatMap((b) => key(b) ?? []);
  const placed = new Set<ButtonName>([
    ...face.map((f) => f.key.button),
    ...left.map((k) => k.button),
    ...right.map((k) => k.button),
    ...D_PAD,
  ]);
  const rest = [...labels.keys()].filter((b) => !placed.has(b));
  const meta = [...META_FIRST.filter((b) => rest.includes(b)), ...rest.filter((b) => !META_FIRST.includes(b))].flatMap(
    (b) => key(b) ?? [],
  );
  return { face, left, right, meta };
}

/** A control's box on the screen, CSS px from the top left. */
export interface TouchRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A button on the screen: round (face buttons) or a rounded box (shoulders, Select, Start). */
export interface TouchSpot {
  key: TouchKey;
  rect: TouchRect;
  round: boolean;
}

export interface TouchGeometry {
  dpad: TouchRect;
  buttons: TouchSpot[];
  menu: TouchRect;
}

/** The sizes, Android's (TouchGeometry), in CSS px. */
export const TOUCH = {
  EDGE: 28,
  FOOT: 22,
  DPAD: 156,
  FACE: 60,
  STEP: 68,
  SHOULDER_W: 96,
  SHOULDER_H: 40,
  TOP: 16,
  META_W: 76,
  META_H: 30,
  META_FOOT: 16,
  META_GAP: 16,
  MENU: 40,
  MENU_TOP: 12,
  /** How far past its drawn edge a control takes a touch. */
  SLOP: 8,
  /** The D-pad's centre that presses nothing, from the middle. */
  DEAD_CENTRE: 14,
} as const;

/** Where everything goes on a screen [width] by [height], for [layout]. */
export function touchGeometry(layout: TouchLayout, width: number, height: number): TouchGeometry {
  const T = TOUCH;
  const cols = Math.max(-1, ...layout.face.map((f) => f.col)) + 1;
  const rows = Math.max(-1, ...layout.face.map((f) => f.row)) + 1;
  const faceX = width - T.EDGE - (T.STEP * (cols - 1) + T.FACE);
  const faceY = height - T.FOOT - (T.STEP * (rows - 1) + T.FACE);
  const buttons: TouchSpot[] = layout.face.map((f) => ({
    key: f.key,
    rect: { x: faceX + T.STEP * f.col, y: faceY + T.STEP * f.row, w: T.FACE, h: T.FACE },
    round: true,
  }));
  const shoulder = (x: number, i: number) => ({
    x,
    y: T.TOP + i * (T.SHOULDER_H + 8),
    w: T.SHOULDER_W,
    h: T.SHOULDER_H,
  });
  for (const [i, key] of layout.left.entries()) buttons.push({ key, rect: shoulder(T.EDGE, i), round: false });
  for (const [i, key] of layout.right.entries()) {
    buttons.push({ key, rect: shoulder(width - T.EDGE - T.SHOULDER_W, i), round: false });
  }
  const metaW = T.META_W * layout.meta.length + T.META_GAP * (layout.meta.length - 1);
  for (const [i, key] of layout.meta.entries()) {
    const x = (width - metaW) / 2 + i * (T.META_W + T.META_GAP);
    buttons.push({ key, rect: { x, y: height - T.META_FOOT - T.META_H, w: T.META_W, h: T.META_H }, round: false });
  }
  return {
    dpad: { x: T.EDGE, y: height - T.FOOT - T.DPAD, w: T.DPAD, h: T.DPAD },
    buttons,
    menu: { x: (width - T.MENU) / 2, y: T.MENU_TOP, w: T.MENU, h: T.MENU },
  };
}

const SECTORS: ButtonName[][] = [
  ["RIGHT"],
  ["DOWN", "RIGHT"],
  ["DOWN"],
  ["DOWN", "LEFT"],
  ["LEFT"],
  ["UP", "LEFT"],
  ["UP"],
  ["UP", "RIGHT"],
];

/**
 * The fingers on the controls and what each holds. A finger holds whatever is under it now, never
 * what it first touched: sliding off a button lets go of it, sliding onto one presses it. A finger
 * that comes down on the D-pad stays the D-pad's until it lifts, its direction the angle from the
 * centre (one of eight, so diagonals press two), so the thumb can roll past the cross. Every
 * control reaches `TOUCH.SLOP` past its edge, so a touch in the gap between two face buttons in a
 * row presses both.
 */
export class TouchFingers {
  private held = new Map<number, ButtonName[]>();
  private onDpad = new Set<number>();
  /** Every button any finger holds now. */
  pressed = new Set<ButtonName>();

  constructor(private geometry: TouchGeometry) {}

  /** A finger came down: returns `pressed`. */
  down(id: number, x: number, y: number): Set<ButtonName> {
    const d = this.geometry.dpad;
    const s = TOUCH.SLOP;
    if (x >= d.x - s && x <= d.x + d.w + s && y >= d.y - s && y <= d.y + d.h + s) this.onDpad.add(id);
    return this.move(id, x, y);
  }

  move(id: number, x: number, y: number): Set<ButtonName> {
    this.held.set(id, this.onDpad.has(id) ? this.direction(x, y) : this.under(x, y));
    return this.update();
  }

  /** A finger lifted, or its gesture was cancelled. */
  up(id: number): Set<ButtonName> {
    this.held.delete(id);
    this.onDpad.delete(id);
    return this.update();
  }

  /** Every finger is gone (the controls are closing). */
  clear(): Set<ButtonName> {
    this.held.clear();
    this.onDpad.clear();
    return this.update();
  }

  private update(): Set<ButtonName> {
    this.pressed = new Set([...this.held.values()].flat());
    return this.pressed;
  }

  private direction(x: number, y: number): ButtonName[] {
    const d = this.geometry.dpad;
    const dx = x - (d.x + d.w / 2);
    const dy = y - (d.y + d.h / 2);
    if (Math.hypot(dx, dy) < TOUCH.DEAD_CENTRE) return [];
    // Screen y grows downwards: 0 is right, 2 down, 4 left, 6 up.
    const sector = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8;
    return SECTORS[sector];
  }

  private under(x: number, y: number): ButtonName[] {
    const s = TOUCH.SLOP;
    return this.geometry.buttons
      .filter(({ rect: r, round }) => {
        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2;
        return round
          ? Math.hypot(x - cx, y - cy) <= r.w / 2 + s
          : Math.abs(x - cx) <= r.w / 2 + s && Math.abs(y - cy) <= r.h / 2 + s;
      })
      .map((spot) => spot.key.button);
  }
}
