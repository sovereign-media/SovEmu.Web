// Pad and keyboard focus for the player's pages (the start choice, cheats, controllers), as the
// Android app moves focus with the D-pad: up or left to the previous control in the container,
// down or right to the next, A (Enter) presses it, B (Escape) is the page's Back. Text fields
// keep their own keys (listenNav leaves typing alone), and a control outside the container
// (an open dropdown's list) keeps its own.

import { type RefObject, useEffect, useRef } from "react";
import { listenNav } from "../../lib/nav";

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex="0"]';

type PadFocusOptions = {
  /** Off while another layer (a menu over the page) takes the pad. */
  enabled: boolean;
  onBack: () => void;
  /** Read on every action: true while the page waits for an input to bind. */
  paused?: RefObject<boolean>;
};

export function usePadFocus(container: RefObject<HTMLElement | null>, { enabled, onBack, paused }: PadFocusOptions) {
  // The caller's callback changes every render; the listener reads the latest.
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    if (!enabled) return;
    // Over a held page (the account menu's Controllers holds the page's own navigation).
    const nav = listenNav(
      (action) => {
        const root = container.current;
        if (!root || paused?.current) return;
        const active = document.activeElement;
        // Focus somewhere else on the page (an open dropdown): leave it its own keys.
        if (active && active !== document.body && !root.contains(active)) return;
        const controls = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const at = active ? controls.indexOf(active as HTMLElement) : -1;
        if (action === "back") return back.current();
        if (action === "accept") return void (at >= 0 ? controls[at].click() : controls[0]?.focus());
        const step = action === "up" || action === "left" ? -1 : action === "down" || action === "right" ? 1 : 0;
        if (!step || !controls.length) return;
        const next = at < 0 ? 0 : Math.max(0, Math.min(controls.length - 1, at + step));
        controls[next].focus();
        controls[next].scrollIntoView({ block: "nearest" });
      },
      { overHold: true },
    );
    return () => nav.stop();
  }, [enabled, container, paused]);
}
