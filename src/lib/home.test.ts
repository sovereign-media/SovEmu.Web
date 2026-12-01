import { describe, expect, it } from "vitest";
import type { Game, HomeFeed } from "./api";
import {
  byline,
  CARD_SHAPES,
  cardArt,
  cardAspect,
  fitWithin,
  heroAdvance,
  heroArt,
  heroStep,
  homeGame,
  moveFocus,
  nextScroll,
  type RowShape,
  resumeNav,
  startFocus,
} from "./home";

const game = (over: Partial<Game> = {}): Game => ({
  id: 7,
  system: "snes",
  title: "A Game",
  tags: [],
  path: "a.sfc",
  size: 1,
  lastPlayedAt: null,
  playCount: 0,
  image: null,
  imageSmall: null,
  cover: null,
  thumb: null,
  video: null,
  imageAspect: null,
  thumbAspect: null,
  fileTitle: null,
  description: null,
  releaseDate: null,
  developer: null,
  publisher: null,
  genre: null,
  players: null,
  rating: null,
  esrb: null,
  esrbBadgeUrl: null,
  modes: [],
  series: [],
  themes: [],
  favourite: false,
  release: null,
  patch: null,
  discs: 1,
  partKind: null,
  ...over,
});

describe("home focus", () => {
  // Hero (stops at its ends), continue playing (empty), systems (wraps), recently added.
  const rows: RowShape[] = [{ length: 3 }, { length: 0 }, { length: 4, wraps: true }, { length: 2, wraps: true }];

  it("starts on the first row with something in it", () => {
    expect(startFocus(rows).row).toBe(0);
    expect(startFocus([{ length: 0 }, { length: 2 }]).row).toBe(1);
  });

  it("skips empty rows and stops at the ends", () => {
    let f = startFocus(rows);
    f = moveFocus(f, "down", rows);
    expect(f.row).toBe(2);
    f = moveFocus(f, "down", rows);
    f = moveFocus(f, "down", rows);
    expect(f.row).toBe(3);
    f = moveFocus(f, "up", rows);
    expect(f.row).toBe(2);
    expect(moveFocus(startFocus(rows), "up", rows).row).toBe(0);
  });

  it("stops the hero at its first and last games", () => {
    // Left on the first featured game used to show the last: the hero is a list with ends.
    let f = startFocus(rows);
    f = moveFocus(f, "left", rows);
    expect(f.cols[0]).toBe(0);
    for (let i = 0; i < 5; i++) f = moveFocus(f, "right", rows);
    expect(f.cols[0]).toBe(2);
  });

  it("wraps a card row and remembers each row's column", () => {
    let f = moveFocus(moveFocus(startFocus(rows), "right", rows), "down", rows);
    f = moveFocus(f, "left", rows);
    expect(f.cols[2]).toBe(3);
    f = moveFocus(f, "right", rows);
    expect(f.cols[2]).toBe(0);
    f = moveFocus(moveFocus(f, "up", rows), "down", rows);
    expect(f.cols[2]).toBe(0);
    expect(f.cols[0]).toBe(1);
  });

  it("keeps a remembered column inside a row that shrank", () => {
    const f = { row: 2, cols: [0, 0, 9, 0] };
    expect(moveFocus(f, "accept", rows).cols[2]).toBe(3);
  });
});

describe("the hero", () => {
  it("moves on by itself up to the last game, and stops there", () => {
    // It used to go round to the first: a player watching it saw the list start again.
    expect(heroAdvance(0, 3)).toBe(1);
    expect(heroAdvance(1, 3)).toBe(2);
    expect(heroAdvance(2, 3)).toBeNull();
  });

  it("holds still with one game or none", () => {
    expect(heroAdvance(0, 1)).toBeNull();
    expect(heroAdvance(0, 0)).toBeNull();
  });

  it("steps between games without wrapping", () => {
    expect(heroStep(0, -1, 3)).toBe(0);
    expect(heroStep(0, 1, 3)).toBe(1);
    expect(heroStep(2, 1, 3)).toBe(2);
    expect(heroStep(0, 1, 0)).toBe(0);
  });
});

describe("homeGame", () => {
  const feed = (over: Partial<HomeFeed> = {}): HomeFeed => ({
    featured: [],
    recent: [],
    favourites: [],
    added: [],
    topRated: [],
    ...over,
  });

  it("finds a game in any row, collections included", () => {
    // A details panel named in the URL (`?details=`) opens on a game from whichever row it was in.
    expect(homeGame(feed({ topRated: [game({ id: 3, title: "Rated" })] }), [], 3)?.title).toBe("Rated");
    expect(homeGame(feed(), [{ games: [game({ id: 4, title: "Kept" })] }], 4)?.title).toBe("Kept");
  });

  it("finds nothing for a game no row shows", () => {
    expect(homeGame(feed({ added: [game({ id: 1 })] }), [], 2)).toBeNull();
  });
});

describe("home art", () => {
  it("prefers the image, then box art", () => {
    expect(heroArt(game({ thumb: "/media/games/7/thumb", image: "/media/games/7/image" }))).toBe(
      "/media/games/7/image",
    );
    expect(heroArt(game({ thumb: "/media/games/7/thumb" }))).toBe("/media/games/7/thumb");
    expect(heroArt(game({ thumb: "/t400", cover: "/t800" }))).toBe("/t800"); // the larger box art
    expect(heroArt(game())).toBeNull();
  });

  it("shows where the player left off on a wide card", () => {
    const autoSave = {
      slot: 0,
      savedAt: 1700,
      screenshotUrl: "/media/games/7/saves/0?t=1700",
      screenshotAspect: 4 / 3,
    };
    expect(cardArt({ ...game({ image: "/media/games/7/image" }), autoSave }, true)).toEqual({
      url: "/media/games/7/saves/0?t=1700",
      kind: "screenshot",
      aspect: 4 / 3,
    });
    expect(cardArt({ ...game({ thumb: "/t" }), autoSave: { ...autoSave, screenshotUrl: null } }, true)?.kind).toBe(
      "art",
    );
    // A portrait card is box art, even for a game with an auto save.
    expect(cardArt({ ...game({ thumb: "/t", thumbAspect: 1.37 }), autoSave })).toEqual({
      url: "/t",
      kind: "art",
      aspect: 1.37,
    });
    expect(cardArt(game())).toBeNull();
  });

  it("gives a portrait card box art and a wide card the image, at a card's size", () => {
    const both = game({ image: "/i1600", imageSmall: "/i480", thumb: "/t" });
    expect(cardArt(both)?.url).toBe("/t");
    expect(cardArt(both, true)?.url).toBe("/i480");
    // Either falls back to the other.
    expect(cardArt(game({ imageSmall: "/i480" }))?.url).toBe("/i480");
    expect(cardArt(game({ thumb: "/t" }), true)?.url).toBe("/t");
  });

  it("carries the shape of the picture it chose", () => {
    const both = game({ imageSmall: "/i480", imageAspect: 4 / 3, thumb: "/t", thumbAspect: 0.73 });
    expect(cardArt(both)?.aspect).toBe(0.73);
    expect(cardArt(both, true)?.aspect).toBe(4 / 3);
    expect(cardArt(game({ thumb: "/t" }))?.aspect).toBeNull(); // not measured yet
  });

  it("shapes a card to its art, within the card's range", () => {
    // A SNES box makes a landscape card, a NES box a portrait one, a jewel case a square one.
    expect(cardAspect(1.37)).toBe(1.37);
    expect(cardAspect(0.73)).toBe(0.73);
    expect(cardAspect(1)).toBe(1);
    // Beyond the range the card stops and the art is trimmed; an unknown shape is the old card.
    expect(cardAspect(19)).toBe(CARD_SHAPES.portrait.max);
    expect(cardAspect(0.4)).toBe(CARD_SHAPES.portrait.min);
    expect(cardAspect(null)).toBe(3 / 4);
    // The Continue card: a 4:3 save fills a 4:3 card; an unknown one keeps 16:9.
    expect(cardAspect(4 / 3, true)).toBe(4 / 3);
    expect(cardAspect(0.75, true)).toBe(1);
    expect(cardAspect(undefined, true)).toBe(16 / 9);
  });

  it("fits a picture whole in a box of another shape", () => {
    expect(fitWithin(4 / 3, 4 / 3)).toEqual({ width: 1, height: 1 });
    expect(fitWithin(16 / 9, 4 / 3)).toEqual({ width: 1, height: 0.75 }); // bars above and below
    expect(fitWithin(0.75, 1)).toEqual({ width: 0.75, height: 1 }); // bars at the sides
    expect(fitWithin(0, 1)).toEqual({ width: 1, height: 1 });
  });

  it("builds a byline from what is known", () => {
    expect(byline(game({ releaseDate: "1996-06-23", developer: "Nintendo", genre: "Platform" }))).toBe(
      "1996 · Nintendo · Platform",
    );
    expect(byline(game({ publisher: "Capcom" }))).toBe("Capcom");
    expect(byline(game())).toBe("");
  });
});

describe("row arrows", () => {
  // 1000 px of cards, 400 px visible: the row scrolls from 0 to 600.
  it("steps most of a screen, stopping at the ends", () => {
    expect(nextScroll(0, 400, 1000, 1)).toBe(320);
    expect(nextScroll(500, 400, 1000, 1)).toBe(600);
    expect(nextScroll(100, 400, 1000, -1)).toBe(0);
  });

  it("loops from either end to the other", () => {
    expect(nextScroll(600, 400, 1000, 1)).toBe(0);
    expect(nextScroll(0, 400, 1000, -1)).toBe(600);
    expect(nextScroll(598, 400, 1000, 1)).toBe(0);
  });

  it("stays put when the row fits", () => {
    expect(nextScroll(0, 400, 300, 1)).toBe(0);
    expect(nextScroll(0, 400, 300, -1)).toBe(0);
  });
});

describe("resumeNav", () => {
  it("moves between Continue and Game details, staying at either end", () => {
    expect(resumeNav("play", "right")).toEqual({ at: "details" });
    expect(resumeNav("details", "right")).toEqual({ at: "details" });
    expect(resumeNav("details", "left")).toEqual({ at: "play" });
    expect(resumeNav("play", "left")).toEqual({ at: "play" });
  });

  it("presses the focused button, and Back closes the panel", () => {
    expect(resumeNav("play", "accept")).toEqual({ press: "play" });
    expect(resumeNav("details", "accept")).toEqual({ press: "details" });
    expect(resumeNav("details", "back")).toBe("close");
  });

  it("keeps the rows behind it still", () => {
    for (const action of ["up", "down", "menu", "search", "pageUp", "pageDown"] as const) {
      expect(resumeNav("play", action)).toBeNull();
    }
  });
});
