// Less motion, when the player's system asks for it (prefers-reduced-motion): the CSS side is in
// global.css; this is the script's, for scrolls and slideshows it starts itself.

/** Whether the player asked for less motion. */
export const reducedMotion = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How a scroll the page starts moves: smoothly, or at once for less motion. */
export const scrollMotion = (): ScrollBehavior => (reducedMotion() ? "auto" : "smooth");
