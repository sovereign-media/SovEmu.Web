// When the screensaver shows, as the Android app decides it (`Idle.kt`): after a while without
// input, only while the page is visible. Hiding the page (another tab, a minimised window) ends
// it, and the wait starts again when the page comes back. After `SLEEP_MINUTES` it goes to
// sleep: dark, silent, and no longer keeping the screen awake.

/** How long the screensaver plays before it goes dark. */
export const SLEEP_MINUTES = 15;

type Listener = () => void;

export class Idle {
  /** Showing the screensaver. */
  on = false;
  /** Played long enough: dark, and the screen may sleep. */
  asleep = false;
  /** The page is visible. */
  foreground = true;

  private lastInput: number;
  private onSince = 0;
  private readonly listeners = new Set<Listener>();

  constructor(private readonly clock: () => number = () => performance.now()) {
    this.lastInput = clock();
  }

  subscribe(l: Listener) {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  }

  private changed() {
    for (const l of this.listeners) l();
  }

  /** A press, touch or stick: the wait starts again. True if it ended the screensaver. */
  input(): boolean {
    this.lastInput = this.clock();
    if (!this.on) return false;
    this.on = false;
    this.asleep = false;
    this.changed();
    return true;
  }

  /** The wait starts again (the screensaver became possible: back in the menus, a game paused). */
  restart() {
    this.lastInput = this.clock();
  }

  /** Shows the screensaver once `minutes` have passed without input (never for 0), and puts it
   *  to sleep once it has played for `sleepMinutes`. */
  check(minutes: number, sleepMinutes = SLEEP_MINUTES) {
    if (!this.foreground || minutes <= 0) return;
    if (this.on) {
      if (!this.asleep && this.clock() - this.onSince >= sleepMinutes * 60_000) {
        this.asleep = true;
        this.changed();
      }
      return;
    }
    if (this.clock() - this.lastInput >= minutes * 60_000) {
      this.on = true;
      this.onSince = this.clock();
      this.changed();
    }
  }

  started() {
    this.foreground = true;
    this.lastInput = this.clock();
    this.changed();
  }

  stopped() {
    this.foreground = false;
    this.on = false;
    this.asleep = false;
    this.changed();
  }
}
