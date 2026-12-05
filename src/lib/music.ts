// Background music for the menus, as every client plays it: the server's tracks (`menuMusic`,
// signed `/media/music/…` URLs; no client ships its own), shuffled, one after another
// (reshuffled after the last), and never one again until at least two others have played: across
// a reshuffle too, and across visits, since this browser remembers the last two. Fades in when the
// menus want it and out when they don't (a game, a hidden page, the switch turned
// off), keeping its place in the track. A browser plays sound only after the page has been used,
// so a wish to play before then waits for the first press or click. Each track that starts is told to `onTrack`, for the now-playing toast.

import { MUSIC_VOLUME } from "./prefs";

/** A track as the server lists it: its id stays the same while its signed URL is renewed. Its
 *  title and artist come from its file's name (`Song_Title(Artist).mp3`); the title is the name
 *  itself when there is no artist. */
export type Track = { id: string; url: string; title: string; artist?: string | null };

/** What the now-playing toast says: the title, and the artist when there is one. */
export function nowPlaying(track: Track): { title: string; artist: string | null } {
  return { title: track.title, artist: track.artist?.trim() || null };
}

const FADE_MS = 600;
const STEPS = 20;

function shuffled<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** How many other tracks play, at least, before one plays again (with fewer tracks than that and
 *  one more, as many as there are). */
export const APART = 2;

/** `ids` in a shuffled order whose first tracks keep APART from the ones played last (`recent`,
 *  oldest first): none plays again until APART others have. */
export function spacedShuffle(ids: string[], recent: string[], random: () => number = Math.random): string[] {
  const apart = Math.min(APART, ids.length - 1);
  const pool = shuffled(ids, random);
  const out: string[] = [];
  while (pool.length) {
    // The pool is shuffled, so its first track that may play is a random one of those that may.
    const near = apart > 0 ? [...recent, ...out].slice(-apart) : [];
    const i = pool.findIndex((id) => !near.includes(id));
    out.push(...pool.splice(Math.max(i, 0), 1));
  }
  return out;
}

const RECENT_KEY = "sovemu.music.recent";

/** The tracks this browser played last, oldest first, as the last visit left them. */
export function loadRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((id) => typeof id === "string").slice(-APART) : [];
  } catch {
    return [];
  }
}

function saveRecent(recent: string[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
  } catch {
    // Private browsing, or storage full: remembered for this visit only.
  }
}

/** The order the tracks play in: shuffled, then shuffled again after the last, with no track
 *  playing again until APART others have. */
export class Playlist {
  private order: string[] = [];
  private at = 0;
  private tracks = new Map<string, Track>();
  private recent: string[];

  /** `recent`: the tracks played last, oldest first; `remember` keeps them for the next visit. */
  constructor(
    private readonly random: () => number = Math.random,
    recent: string[] = [],
    private readonly remember: (recent: string[]) => void = () => {},
  ) {
    this.recent = recent.slice(-APART);
  }

  /** The server's list, read again: renewed URLs are taken as they are; a list of other tracks
   *  starts a new order. */
  set(tracks: Track[]) {
    this.tracks = new Map(tracks.map((t) => [t.id, t]));
    const ids = tracks.map((t) => t.id);
    const same = ids.length === this.order.length && ids.every((id) => this.order.includes(id));
    if (same) return;
    this.order = spacedShuffle(ids, this.recent, this.random);
    this.at = 0;
  }

  /** The track `id` has started: it, and the one before it, wait APART tracks to play again. */
  played(id: string) {
    this.recent = [...this.recent.filter((r) => r !== id), id].slice(-APART);
    this.remember(this.recent);
  }

  get size() {
    return this.order.length;
  }

  /** The URL of the track to play now; null with no tracks. */
  current(): string | null {
    return this.track()?.url ?? null;
  }

  /** The track to play now; null with no tracks. */
  track(): Track | null {
    const id = this.order[this.at];
    return id === undefined ? null : (this.tracks.get(id) ?? null);
  }

  /** Moves on to the next track, reshuffling after the last. */
  advance() {
    if (!this.order.length) return;
    this.at = (this.at + 1) % this.order.length;
    if (this.at === 0) this.order = spacedShuffle(this.order, this.recent, this.random);
  }
}

export class MenuMusic {
  private readonly playlist = new Playlist(Math.random, loadRecent(), saveRecent);
  private failures = 0;
  private audio: HTMLAudioElement | null = null;
  private wanted = false;
  private fade = 0;
  private waitingForGesture = false;
  private volume = MUSIC_VOLUME;

  /** `onTrack`: told each time a track starts (not when one resumes after a fade out). */
  constructor(private readonly onTrack: (track: Track) => void = () => {}) {}

  /** The server's tracks (its list, read again: the same tracks with renewed URLs). The one
   *  playing goes on; a later one starts from its new URL. */
  setTracks(tracks: Track[]) {
    this.playlist.set(tracks);
    this.failures = 0;
    if (this.wanted && !this.audio) this.resume();
  }

  /** Whether the menus want music now: fades in or out to match. */
  play(on: boolean) {
    if (on === this.wanted) return;
    this.wanted = on;
    if (on) this.resume();
    else this.fadeTo(0, true);
  }

  /** The player's chosen volume, 0 to 1: heard at once if a track is playing. */
  setVolume(volume: number) {
    this.volume = volume;
    if (!this.wanted || !this.audio) return;
    clearInterval(this.fade);
    this.audio.volume = volume;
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
    const track = this.playlist.track();
    if (!this.audio && !track) return;
    const audio = this.audio ?? this.start(track!);
    audio.play().then(
      () => this.fadeTo(this.volume),
      // Not allowed yet (nothing on the page has been pressed): try again at the first press.
      () => this.wait(),
    );
  }

  private start(track: Track): HTMLAudioElement {
    const audio = new Audio(track.url);
    audio.volume = 0;
    const next = () => {
      if (this.audio !== audio) return;
      this.audio = null;
      this.playlist.advance();
      if (this.wanted) this.resume();
    };
    audio.onended = next;
    let started = false;
    audio.onplaying = () => {
      this.failures = 0;
      // Its first sound: a new track. Playing again after a fade out is the same one going on.
      if (started || this.audio !== audio) return;
      started = true;
      this.playlist.played(track.id);
      this.onTrack(track);
    };
    // A track that cannot play (removed from the server, its URL expired): the next one, until
    // every track has failed in a row; the server's list, read again, tries them afresh.
    audio.onerror = () => {
      if (++this.failures < this.playlist.size) return next();
      if (this.audio === audio) this.audio = null;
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
