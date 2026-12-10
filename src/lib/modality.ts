// How the player is driving the page, as Android tells touch mode from D-pad focus: a list's
// highlighted row (the game menu's, a save's, a filter's) and a rail that opens on focus belong to
// the keyboard and the pad; under a finger the row tapped is simply chosen, as on the Android
// app's phones and tablets. The page carries it as `data-input` on <html>, which the `touch:`
// variant (global.css) reads.

export type Modality = "touch" | "keys";

type ModalityTarget = Pick<EventTarget, "addEventListener" | "removeEventListener">;

/** The modality an event moves the page to, or null for one that says nothing (a mouse). */
export function modalityOf(event: Event): Modality | null {
  if (event.type === "keydown") return "keys";
  if (event.type === "pointerdown") {
    const kind = (event as PointerEvent).pointerType;
    return kind === "touch" || kind === "pen" ? "touch" : null;
  }
  return null;
}

/** The modality a page starts in: touch on a device whose only pointer is coarse. */
export function initialModality(matches: (query: string) => boolean): Modality {
  return matches("(any-pointer: coarse)") && !matches("(any-pointer: fine)") ? "touch" : "keys";
}

let root: HTMLElement | null = null;
let touchOnly = false;

/**
 * Whether the device has only a touch screen, as tracking found it: no keyboard is listed among
 * its controllers until a key is pressed (a tablet's Controllers says none is connected, as the
 * Android app's does).
 */
export const touchOnlyDevice = () => touchOnly;

/** Whether the page is under a finger now. */
export const underTouch = () => root?.dataset.input === "touch";

/** Marks the page with a modality; the pad's navigation calls it as it acts (nav.ts). */
export function markModality(modality: Modality) {
  if (root && root.dataset.input !== modality) root.dataset.input = modality;
}

/** Starts tracking on the document's root element, from the device's pointers; returns the stop. */
export function trackModality(
  element: HTMLElement,
  events: ModalityTarget,
  matches: (query: string) => boolean,
): () => void {
  root = element;
  const start = initialModality(matches);
  touchOnly = start === "touch";
  markModality(start);
  const seen = (e: Event) => {
    const next = modalityOf(e);
    if (next) markModality(next);
  };
  for (const type of ["keydown", "pointerdown"]) events.addEventListener(type, seen, { capture: true });
  return () => {
    for (const type of ["keydown", "pointerdown"]) events.removeEventListener(type, seen, { capture: true });
    root = null;
    touchOnly = false;
  };
}
