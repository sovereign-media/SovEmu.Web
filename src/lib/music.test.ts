import { describe, expect, it } from "vitest";
import { Playlist } from "./music";

const tracks = (...ids: string[]) => ids.map((id) => ({ id, url: `/media/music/${id}?sig=1` }));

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
      { id: "a", url: "/media/music/a?sig=2" },
      { id: "b", url: "/media/music/b?sig=2" },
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
