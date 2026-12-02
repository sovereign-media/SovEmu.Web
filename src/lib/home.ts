// The home screen: a hero of featured games over rows (continue playing, systems, recently
// added), as Sovereign's home. Moving between them with a pad or the keyboard, and which
// picture each game shows, are worked out here.
import type { Collection, Game, HomeFeed, RecentGame } from "./api";
import type { NavAction } from "./nav";

/** Where the focus is: a row, and the column last focused in every row. */
export interface Focus {
  row: number;
  cols: number[];
}

/** A row's length, and whether it wraps at its ends (the card rows) rather than stopping (the
 *  hero, which never wraps). */
export interface RowShape {
  length: number;
  wraps?: boolean;
}

export const startFocus = (rows: RowShape[]): Focus => ({
  row: Math.max(
    0,
    rows.findIndex((r) => r.length > 0),
  ),
  cols: rows.map(() => 0),
});

/** The focus after `action`; up and down skip empty rows, left and right stay in the row. */
export function moveFocus(focus: Focus, action: NavAction, rows: RowShape[]): Focus {
  const cols = rows.map((r, i) => Math.min(focus.cols[i] ?? 0, Math.max(0, r.length - 1)));
  const shape = rows[focus.row];
  if (action === "up" || action === "down") {
    const dir = action === "up" ? -1 : 1;
    for (let r = focus.row + dir; r >= 0 && r < rows.length; r += dir) {
      if (rows[r].length > 0) return { row: r, cols };
    }
    return { row: focus.row, cols };
  }
  if ((action === "left" || action === "right") && shape?.length) {
    const dir = action === "left" ? -1 : 1;
    const next = cols[focus.row] + dir;
    cols[focus.row] = shape.wraps
      ? (next + shape.length) % shape.length
      : Math.min(Math.max(next, 0), shape.length - 1);
  }
  return { row: focus.row, cols };
}

/** How far one click of a row's arrow moves it: most of the visible width, keeping a card of
 *  context. */
export const SCROLL_STEP = 0.8;

/** Where an arrow click takes a row scrolled to `left` (of `total`, `width` visible): a step
 *  that way, and from either end round to the other, so a row loops as the hero does. */
export function nextScroll(left: number, width: number, total: number, dir: -1 | 1): number {
  const max = Math.max(0, total - width);
  const atEnd = dir > 0 ? left >= max - 4 : left <= 4;
  if (atEnd) return dir > 0 ? 0 : max;
  return Math.min(max, Math.max(0, left + dir * width * SCROLL_STEP));
}

/** The hero's game after `index` when it moves on by itself, or null where it stops: at the
 *  last game (it never wraps round to the first), or with fewer than two. */
export function heroAdvance(index: number, count: number): number | null {
  return index < count - 1 ? index + 1 : null;
}

/** The hero's game a step (`dir`) from `index`: the ends are ends. */
export function heroStep(index: number, dir: -1 | 1, count: number): number {
  return Math.min(Math.max(index + dir, 0), Math.max(0, count - 1));
}

/** The game `id` from any of Home's rows (or a collection's), or null if none shows it: what a
 *  details panel named in the URL opens on. */
export function homeGame(feed: HomeFeed, collections: Pick<Collection, "games">[], id: number): Game | null {
  const rows: Game[][] = [
    feed.featured,
    feed.recent,
    feed.favourites,
    feed.added,
    feed.topRated,
    ...collections.map((c) => c.games),
  ];
  for (const row of rows) {
    const found = row.find((g) => g.id === id);
    if (found) return found;
  }
  return null;
}

/** The hero's backdrop: a screenshot-style image if there is one, else the box art (large). */
export function heroArt(g: Pick<Game, "image" | "cover" | "thumb">): string | null {
  return g.image ?? g.cover ?? g.thumb ?? null;
}

/** A card's picture, at a card's size, with its shape (width over height; null when the server
 *  has not measured it). A wide (landscape) card shows where the player left off (the auto
 *  save's screenshot, at the shape the player shows it), else a screenshot-style image, else the
 *  box art; a portrait card shows the box art, else the image. */
export function cardArt(
  g: Pick<Game, "imageSmall" | "thumb" | "imageAspect" | "thumbAspect"> & { autoSave?: RecentGame["autoSave"] },
  wide = false,
): { url: string; kind: "screenshot" | "art"; aspect: number | null } | null {
  const save = wide ? g.autoSave : null;
  if (save?.screenshotUrl)
    return { url: save.screenshotUrl, kind: "screenshot", aspect: save.screenshotAspect ?? null };
  const image = g.imageSmall ? { url: g.imageSmall, kind: "art" as const, aspect: g.imageAspect ?? null } : null;
  const box = g.thumb ? { url: g.thumb, kind: "art" as const, aspect: g.thumbAspect ?? null } : null;
  return (wide ? (image ?? box) : (box ?? image)) ?? null;
}

/** The shapes a Home card takes, width over height: a box-art card from a tall clamshell to a
 *  wide SNES box, a Continue card from square to 16:9. Art beyond them is trimmed to fit, and a
 *  card whose art's shape is not known takes the fallback. */
export const CARD_SHAPES = {
  portrait: { min: 0.65, max: 1.5, fallback: 3 / 4 },
  wide: { min: 1, max: 16 / 9, fallback: 16 / 9 },
} as const;

/** A Home card's height in pixels: its width varies with its art, so a row's cards line up. The
 *  portrait card's is that of the old 160 px 3:4 card; the wide card's that of the old 288 px
 *  16:9 one. */
export const CARD_HEIGHT = { portrait: 640 / 3, wide: 162 } as const;

/** The shape of a Home card for its art: the art's own, within the card's range. */
export function cardAspect(aspect: number | null | undefined, wide = false): number {
  const s = wide ? CARD_SHAPES.wide : CARD_SHAPES.portrait;
  return aspect && aspect > 0 ? Math.min(s.max, Math.max(s.min, aspect)) : s.fallback;
}

/** Where a picture of shape `picture` sits, whole, in a box of shape `box` (each width over
 *  height): its width and height as fractions of the box's. */
export function fitWithin(picture: number, box: number): { width: number; height: number } {
  if (!(picture > 0) || !(box > 0)) return { width: 1, height: 1 };
  return picture >= box ? { width: 1, height: box / picture } : { width: picture / box, height: 1 };
}

/** "1996 · Nintendo · Platform", from what is known. */
export function byline(g: Game): string {
  return [g.releaseDate?.slice(0, 4), g.developer ?? g.publisher, g.genre].filter(Boolean).join(" · ");
}

/** How far a pad or key scrolls a game's panel over Home, in pixels (up is negative): a step for
 *  up and down, most of a screen for the shoulders (pageUp, pageDown); null for anything else.
 *  The panel's list moved only with the mouse, so the description and the saves under the
 *  buttons were out of a pad's reach. */
export function panelScroll(action: NavAction, viewport: number): number | null {
  const page = Math.round(viewport * 0.8);
  if (action === "up") return -PANEL_STEP;
  if (action === "down") return PANEL_STEP;
  if (action === "pageUp") return -page;
  if (action === "pageDown") return page;
  return null;
}

/** A pad's step through a game's panel, in pixels: a few lines of its description. */
export const PANEL_STEP = 160;
