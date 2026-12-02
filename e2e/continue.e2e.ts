// Home's "Continue playing": a card opens the game's panel over Home, as every other card does,
// rather than starting the game, and Back gives the focus back to the card. The stand-in library
// has never been played, so the test puts one of its games in the row: the home feed's answer
// is the server's own, with that one game given a play and an auto save.

import { expect, type Page, test } from "@playwright/test";

/** A key held for a few frames, as a person presses it: the page polls held keys each frame. */
async function press(page: Page, key: string) {
  await page.keyboard.down(key);
  await page.waitForTimeout(80);
  await page.keyboard.up(key);
}

async function withAPlayedGame(page: Page) {
  await page.route("**/graphql", async (route) => {
    const query = String(route.request().postDataJSON()?.query ?? "");
    if (!query.includes("query Home")) return route.fallback();
    const response = await route.fetch();
    const json = await response.json();
    const game = json.data.home.added.find((g: { title: string }) => g.title === "Stand-in Quest");
    json.data.home.recent = [
      {
        ...game,
        playCount: 3,
        lastPlayedAt: "2026-01-01 12:00:00",
        autoSave: { slot: 0, savedAt: Date.now() / 1000 - 2 * 3600, screenshotUrl: null },
      },
    ];
    await route.fulfill({ response, json });
  });
}

test("a Continue playing card opens the game's panel, and Back comes back to it", async ({ page }) => {
  await withAPlayedGame(page);
  await page.goto("/");
  const row = page.locator("section", { hasText: "Continue playing" });
  await row.getByRole("button", { name: /Stand-in Quest/ }).click();

  // The game's own panel, over Home: never a panel of its own first, never the system page.
  await expect(page).toHaveURL(/\/\?details=\d+$/);
  const panel = page.getByRole("dialog", { name: "Stand-in Quest" });
  await expect(panel.getByRole("button", { name: /favourite/i })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Game details" })).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(1);

  await press(page, "Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await expect(row.getByRole("button").first()).toBeFocused();
});

test("the pad scrolls the panel down and back up to the title", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await withAPlayedGame(page);
  await page.goto("/");
  await page
    .locator("section", { hasText: "Continue playing" })
    .getByRole("button", { name: /Stand-in Quest/ })
    .click();
  const list = page.locator("[data-panel-list]");
  await expect(list).toBeVisible();
  const top = () => list.evaluate((e) => e.scrollTop);
  const room = await list.evaluate((e) => e.scrollHeight - e.clientHeight);
  test.skip(room <= 0, "the panel fits: nothing to scroll");
  await press(page, "ArrowDown");
  await expect.poll(top).toBeGreaterThan(0);
  await press(page, "PageUp");
  await expect.poll(top).toBe(0);
  await expect(page.getByRole("dialog", { name: "Stand-in Quest" }).getByRole("heading")).toBeInViewport();
});
