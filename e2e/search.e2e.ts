// Search across every system: the matches as a row per system, the system with the best match
// first (the server's `searchBySystem`), and the pad from the field into the rows and on to a
// game's system. Every stand-in game holds the words "stand-in".

import { expect, type Page, test } from "@playwright/test";

/** A key held for a few frames, as a person presses it: the page polls held keys each frame. */
async function press(page: Page, key: string) {
  await page.keyboard.down(key);
  await page.waitForTimeout(80);
  await page.keyboard.up(key);
}

test("search shows a row per system, the best match's first, and opens a game's system", async ({ page }) => {
  await page.goto("/search/?q=stand-in");
  const rows = page.getByRole("main").getByRole("region");
  const row = (game: RegExp) => rows.filter({ has: page.getByRole("button", { name: game }) });

  // "Stand-in Quest" starts with the words, so its system's row comes first, with both its games.
  await expect(rows.first().getByRole("button", { name: /Stand-in Quest/ })).toBeVisible();
  await expect(rows.first().getByRole("button", { name: /Another Stand-in/ })).toBeVisible();
  // Every other system with a match has a row of its own, not a place in the first one.
  await expect(row(/Super Stand-in/)).toHaveCount(1);
  await expect(row(/Pocket Stand-in/)).toHaveCount(1);
  expect(await row(/Super Stand-in/).getAttribute("aria-label")).not.toBe(
    await rows.first().getAttribute("aria-label"),
  );

  // Down from the field enters the first row; A (Enter) opens the game on its system's page.
  await page.getByRole("searchbox", { name: "Search every system" }).press("ArrowDown");
  await press(page, "Enter");
  await expect(page).toHaveURL(/\/system\/\?id=nes&game=\d+/);
});

test("search says so when nothing matches", async ({ page }) => {
  await page.goto("/search/?q=no-such-game");
  await expect(page.getByText("No games match. Try fewer words.")).toBeVisible();
  await expect(page.getByRole("main").getByRole("region")).toHaveCount(0);
});
