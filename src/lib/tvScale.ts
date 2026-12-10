// The TV apps' scale, for the game grids and Home's rows. Android lays a TV out on 1280 dp
// whatever its pixels (the iOS app draws 1.5 points per dp on its 1920-point screen), so a
// 152 dp grid cell is always the same share of the screen. The web draws in CSS pixels, so on a
// monitor wider than 1280 the same cell was a smaller share, and a row held twice the games.
// `--tv-scale` (read by the `tv-scale` utility, global.css) is the window's width over 1280,
// never below 1: what is drawn in it is the TV's share of the window.

/** The TV's width in dp, which the web's cards are sized in. */
export const TV_WIDTH = 1280;

/** How much to zoom what is drawn in TV dp: never smaller than the web's own size. */
export function tvScale(windowWidth: number): number {
  return windowWidth > TV_WIDTH ? windowWidth / TV_WIDTH : 1;
}

type ScaleWindow = Pick<Window, "innerWidth" | "addEventListener" | "removeEventListener">;

/** Keeps `--tv-scale` on `root` the window's, as it is resized; returns the stop. */
export function trackTvScale(root: HTMLElement, win: ScaleWindow): () => void {
  const apply = () => root.style.setProperty("--tv-scale", String(tvScale(win.innerWidth)));
  apply();
  win.addEventListener("resize", apply);
  return () => win.removeEventListener("resize", apply);
}
