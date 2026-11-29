import { describe, expect, it } from "vitest";
import { APART, nowPlaying, Playlist, spacedShuffle } from "./music";

const tracks = (...ids: string[]) => ids.map((id) => ({ id, url: `/media/music/${id}?sig=1`, title: id }));

describe("the menu music's playlist", () => {
  it("plays every track once before any plays again", () => {
    const list = new Playlist(() => 0.5);
    list.set(tracks("a", "b", "c"));
    const heard = new Set<string | null>();
    for (let i = 0; i < 3; i++) {
      heard.add(list.current());
      list.advance();
    }
    expect(heard.size).toBe(3);
  });

  it("keeps its place when the list is read again with renewed URLs", () => {
    // The server's signed URLs expire, so the list is read again now and then: the track playing
    // must not restart, and the next one must start from its new URL.
    const list = new Playlist(() => 0.5);
    list.set(tracks("a", "b"));
    list.advance();
    const playing = list.current();
    list.set([
      { id: "a", url: "/media/music/a?sig=2", title: "a" },
      { id: "b", url: "/media/music/b?sig=2", title: "b" },
    ]);
    expect(list.current()).toBe(playing?.replace("sig=1", "sig=2"));
  });

  it("starts a new order when the tracks change, and has nothing to play with none", () => {
    const list = new Playlist(() => 0);
    list.set(tracks("a"));
    expect(list.current()).toBe("/media/music/a?sig=1");
    list.set(tracks("a", "b"));
    expect(list.size).toBe(2);
    list.set([]);
    expect(list.current()).toBeNull();
    list.advance();
    expect(list.current()).toBeNull();
  });
});

/** A seeded random, so a failure can be run again. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed / 2 ** 31;
  };
}

/** Plays `count` tracks, as the player does: each track told as it starts. */
function listen(list: Playlist, count: number): string[] {
  const heard: string[] = [];
  for (let i = 0; i < count; i++) {
    const id = list.track()!.id;
    heard.push(id);
    list.played(id);
    list.advance();
  }
  return heard;
}

/** No track in `heard` within APART of its last play. */
function expectSpaced(heard: string[]) {
  for (const [i, id] of heard.entries()) expect(heard.slice(Math.max(0, i - APART), i)).not.toContain(id);
}

describe("the menu music's spacing", () => {
  it("plays no track again until two others have, across every reshuffle", () => {
    for (const n of [3, 4, 6, 12]) {
      for (let seed = 1; seed <= 50; seed++) {
        const list = new Playlist(seeded(seed));
        list.set(tracks(...Array.from({ length: n }, (_, i) => `t${i}`)));
        const heard = listen(list, n * 8);
        expectSpaced(heard);
      }
    }
  });

  it("keeps away from the tracks the last visit played last", () => {
    for (let seed = 1; seed <= 50; seed++) {
      let kept: string[] = [];
      const first = new Playlist(seeded(seed), [], (r) => (kept = r));
      first.set(tracks("a", "b", "c", "d"));
      const before = listen(first, 5);
      const again = new Playlist(seeded(seed + 1000), kept);
      again.set(tracks("a", "b", "c", "d"));
      const heard = [...before, ...listen(again, 4)];
      expectSpaced(heard);
    }
  });

  it("still plays every track once a round, and does what it can with one or two", () => {
    const order = spacedShuffle(["a", "b", "c", "d"], ["c", "d"], seeded(7));
    expect([...order].sort()).toEqual(["a", "b", "c", "d"]);
    expect(order.slice(0, 2)).not.toContain("d");
    expect(order[0]).not.toBe("c");
    expect(spacedShuffle(["a", "b"], ["a"], seeded(1))).toEqual(["b", "a"]);
    expect(spacedShuffle(["a"], ["a"], seeded(1))).toEqual(["a"]);
    expect(spacedShuffle([], ["a"], seeded(1))).toEqual([]);
  });
});

describe("the now-playing toast", () => {
  it("says the title, and the artist only when there is one", () => {
    const track = { id: "x", url: "/media/music/x", title: "Green Hill Zone" };
    expect(nowPlaying({ ...track, artist: "Masato Nakamura" })).toEqual({
      title: "Green Hill Zone",
      artist: "Masato Nakamura",
    });
    expect(nowPlaying({ ...track, artist: null })).toEqual({ title: "Green Hill Zone", artist: null });
    expect(nowPlaying({ ...track, artist: " " })).toEqual({ title: "Green Hill Zone", artist: null });
    expect(nowPlaying(track).artist).toBeNull();
  });
});
