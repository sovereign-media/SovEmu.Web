// Background music for the menus, as the Android app plays it (`MenuMusic.kt`): every MP3 in
// `src/assets/music/`, shuffled, one after another (reshuffled after the last). Fades in when
// the menus want it and out when they don't (a game, the screensaver, a hidden page, the switch
// turned off), keeping its place in the track. A browser plays sound only after the page has
// been used, so a wish to play before then waits for the first press or click.

const TRACKS = Object.values(
  import.meta.glob<string>("../assets/music/*.mp3", { eager: true, query: "?url", import: "default" }),
);

/** Under the game's own sounds: background, not foreground. */
const VOLUME = 0.5;
const FADE_MS = 600;
const STEPS = 20;

function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export class MenuMusic {
  private order = shuffled(TRACKS);
  private next = 0;
  private audio: HTMLAudioElement | null = null;
  private wanted = false;
  private fade = 0;
  private waitingForGesture = false;

  /** Whether the menus want music now: fades in or out to match. */
  play(on: boolean) {
    if (on === this.wanted) return;
    this.wanted = on;
    if (on) this.resume();
    else this.fadeTo(0, true);
  }

  /** Stops for good (the page is going). */
  close() {
    clearInterval(this.fade);
    this.audio?.pause();
    this.audio = null;
    this.wanted = false;
    this.unwait();
  }

  private resume() {
    if (!TRACKS.length) return;
    const audio = this.audio ?? this.start(this.order[this.next]);
    audio.play().then(
      () => this.fadeTo(VOLUME),
      // Not allowed yet (nothing on the page has been pressed): try again at the first press.
      () => this.wait(),
    );
  }

  private start(url: string): HTMLAudioElement {
    const audio = new Audio(url);
    audio.volume = 0;
    audio.onended = () => {
      this.audio = null;
      this.next = (this.next + 1) % this.order.length;
      if (this.next === 0) this.order = shuffled(TRACKS);
      if (this.wanted) this.resume();
    };
    this.audio = audio;
    return audio;
  }

  private readonly gesture = () => {
    this.unwait();
    if (this.wanted) this.resume();
  };

  private wait() {
    if (this.waitingForGesture) return;
    this.waitingForGesture = true;
    for (const type of ["pointerdown", "keydown"]) addEventListener(type, this.gesture, { capture: true });
  }

  private unwait() {
    if (!this.waitingForGesture) return;
    this.waitingForGesture = false;
    for (const type of ["pointerdown", "keydown"]) removeEventListener(type, this.gesture, { capture: true });
  }

  /** Ramps the volume to `target` over FADE_MS; at silence, pauses (keeping its place) if `pause`. */
  private fadeTo(target: number, pause = false) {
    clearInterval(this.fade);
    const audio = this.audio;
    if (!audio) return;
    const from = audio.volume;
    let step = 0;
    this.fade = window.setInterval(() => {
      step++;
      audio.volume = Math.min(1, Math.max(0, from + ((target - from) * step) / STEPS));
      if (step < STEPS) return;
      clearInterval(this.fade);
      if (pause && target === 0) audio.pause();
    }, FADE_MS / STEPS);
  }
}
