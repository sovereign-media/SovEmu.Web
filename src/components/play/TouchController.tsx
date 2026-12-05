// On-screen controls for a phone or tablet with nothing else to play with, as the Android app's
// (`TouchController.kt`): each system's own buttons, the D-pad in the bottom-left corner, the
// face buttons in the bottom-right, the shoulders in the top corners, Select, Start and the rest
// bottom centre, and the menu button top centre, the way out of a game on a phone. One touch
// surface follows every finger (`lib/touchPad.ts`): sliding off a button lets go of it, sliding
// onto another presses it, and the D-pad takes diagonals. Every control has a white edge inside a
// black one, so it shows on any picture.

import { useQuery } from "@tanstack/react-query";
import { Menu } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { q } from "../../lib/data";
import type { ButtonName } from "../../lib/protocol";
import { TouchFingers, type TouchRect, touchGeometry, touchLayout } from "../../lib/touchPad";
import { cn } from "../ui/cn";

/** The look every control shares: a dark, mostly clear fill in a white edge in a black one. */
const EDGED =
  "absolute grid place-items-center border-2 border-white/95 font-extrabold shadow-[0_0_0_1.5px_rgb(0_0_0/0.9),inset_0_0_0_1px_rgb(0_0_0/0.6)]";
/** At rest: the dark fill, and a white label outlined in black. Held: filled white, a dark label. */
const REST = "bg-[rgb(12_15_22/0.34)] text-white [text-shadow:0_0_2px_#000,0_0_2px_#000]";
const HELD = "bg-white/90 text-slate-950";

const box = (r: TouchRect) => ({ left: r.x, top: r.y, width: r.w, height: r.h });

type TouchControllerProps = {
  /** The game's system, for its buttons and their labels. */
  system: string;
  onButton: (button: ButtonName, down: boolean) => void;
  onMenu: () => void;
};

export function TouchController({ system, onButton, onMenu }: TouchControllerProps) {
  const controls = useQuery(q.systemControls(system));
  const buttons = (controls.data?.controls?.buttons ?? null) as { button: ButtonName; label: string }[] | null;
  const layout = useMemo(() => touchLayout(system, buttons), [system, buttons]);
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const geometry = useMemo(() => size && touchGeometry(layout, size.w, size.h), [layout, size]);

  const [pressed, setPressed] = useState<ReadonlySet<ButtonName>>(new Set());
  const held = useRef<ReadonlySet<ButtonName>>(new Set());
  const fingers = useRef<TouchFingers | null>(null);
  const report = useRef(onButton);
  report.current = onButton;
  /** Passes each change on and draws it. */
  const hold = (now: ReadonlySet<ButtonName>) => {
    for (const b of held.current) if (!now.has(b)) report.current(b, false);
    for (const b of now) if (!held.current.has(b)) report.current(b, true);
    held.current = new Set(now);
    setPressed(held.current);
  };
  const holdRef = useRef(hold);
  holdRef.current = hold;
  // A new geometry (the screen turned, the labels loaded) starts the fingers afresh, and whatever
  // is held as the controls go (the menu opened, a pad connected) is let go.
  useEffect(() => {
    fingers.current = geometry ? new TouchFingers(geometry) : null;
    return () => holdRef.current(new Set());
  }, [geometry]);

  const at = (e: React.PointerEvent) => {
    const r = root.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a surface for fingers alone (a keyboard or a pad plays without it); its one control a screen reader needs, the menu, is a real button.
    <div
      ref={root}
      className="absolute inset-0 z-10 touch-none select-none"
      onPointerDown={(e) => {
        if (!fingers.current) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        hold(fingers.current.down(e.pointerId, ...at(e)));
      }}
      onPointerMove={(e) => {
        if (fingers.current && e.currentTarget.hasPointerCapture(e.pointerId)) {
          hold(fingers.current.move(e.pointerId, ...at(e)));
        }
      }}
      onPointerUp={(e) => fingers.current && hold(fingers.current.up(e.pointerId))}
      onPointerCancel={(e) => fingers.current && hold(fingers.current.up(e.pointerId))}
      onContextMenu={(e) => e.preventDefault()}
    >
      {geometry && (
        <>
          <DPad rect={geometry.dpad} held={pressed} />
          {geometry.buttons.map(({ key, rect, round }) => (
            <div
              key={key.button}
              // Drawn for fingers alone: a screen reader has the menu button, and a keyboard plays.
              aria-hidden
              data-touch-button={key.button}
              style={box(rect)}
              className={cn(
                EDGED,
                round ? "rounded-full text-xl" : rect.h >= 40 ? "rounded-xl text-[15px]" : "rounded-xl text-[13px]",
                pressed.has(key.button) ? HELD : REST,
              )}
            >
              {key.label}
            </div>
          ))}
          <button
            type="button"
            aria-label="Menu"
            style={box(geometry.menu)}
            className={cn(EDGED, REST, "cursor-pointer rounded-full")}
            // Its own: never a finger the controls follow.
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onMenu}
          >
            <Menu className="size-[18px] drop-shadow-[0_0_1px_#000]" />
          </button>
        </>
      )}
    </div>
  );
}

type DPadProps = { rect: TouchRect; held: ReadonlySet<ButtonName> };

const CROSS = "M54 3H102V54H153V102H102V153H54V102H3V54H54Z";

/** The D-pad's cross, its held arms filled, an arrow on each arm. */
function DPad({ rect, held }: DPadProps) {
  const arm = (b: ButtonName) => (held.has(b) ? "rgb(255 255 255 / 0.9)" : "none");
  // On a held arm the arrow turns dark, as a held button's label does.
  const arrow = (b: ButtonName) => (held.has(b) ? "#020617" : "#fff");
  return (
    <svg className="absolute" style={box(rect)} viewBox="0 0 156 156" aria-hidden data-touch-dpad>
      <path d={CROSS} fill="rgb(12 15 22 / 0.34)" />
      <rect x="56" y="5" width="44" height="49" fill={arm("UP")} />
      <rect x="56" y="102" width="44" height="49" fill={arm("DOWN")} />
      <rect x="5" y="56" width="49" height="44" fill={arm("LEFT")} />
      <rect x="102" y="56" width="49" height="44" fill={arm("RIGHT")} />
      <path d={CROSS} fill="none" stroke="#000" strokeWidth="5" strokeLinejoin="round" />
      <path d={CROSS} fill="none" stroke="#fff" strokeWidth="2.4" strokeLinejoin="round" />
      <g stroke="#000" strokeWidth="1.5" strokeLinejoin="round">
        <path d="M78 16L88 32H68Z" fill={arrow("UP")} />
        <path d="M78 140L88 124H68Z" fill={arrow("DOWN")} />
        <path d="M16 78L32 68V88Z" fill={arrow("LEFT")} />
        <path d="M140 78L124 68V88Z" fill={arrow("RIGHT")} />
      </g>
    </svg>
  );
}
