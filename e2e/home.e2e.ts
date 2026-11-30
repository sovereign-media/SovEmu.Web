// Home's hero and details, and a system page's header, as the Android app now has them: the
// hero stops at its ends, names the system in full under the title and opens the game's details
// over Home; game cards open those details too; a system page's header shares the brand's line.
// The stand-in library has no artwork, so nothing is featured: the test features the server's
// own recently added games, with a busy stand-in picture and a description, so the screenshot
// shows the copy's outline and the artwork's fade into the page.

import { expect, type Page, test } from "@playwright/test";

/** Bright stripes in every direction: the worst case for reading text over a picture. */
const ART = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900">
  <defs><pattern id="p" width="80" height="80" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
    <rect width="80" height="80" fill="#f8fafc"/><rect width="40" height="80" fill="#f59e0b"/>
    <rect y="40" width="80" height="14" fill="#4169e1"/></pattern></defs>
  <rect width="1600" height="900" fill="url(#p)"/></svg>`;

async function withFeaturedGames(page: Page) {
  await page.route("**/e2e-hero-art.svg", (route) => route.fulfill({ contentType: "image/svg+xml", body: ART }));
  await page.route("**/graphql", async (route) => {
    const query = String(route.request().postDataJSON()?.query ?? "");
    if (!query.includes("query Home")) return route.fallback();
    const response = await route.fetch();
    const json = await response.json();
    json.data.home.featured = json.data.home.added.slice(0, 3).map((g: object) => ({
      ...g,
      image: "/e2e-hero-art.svg",
      releaseDate: "1991-11-21",
      developer: "Stand-in Studios",
      genre: "Platform",
      description: "A stand-in for a real game, with a description long enough to wrap onto a second line, as most do.",
    }));
    await route.fulfill({ response, json });
  });
}

const hero = (page: Page) => page.getByRole("region", { name: "Featured games" });

test("the hero stops at its first and last games, and names the system in full", async ({ page }) => {
  await withFeaturedGames(page);
  await page.goto("/");
  const carousel = hero(page);
  await expect(carousel.getByRole("button", { name: "Details" })).toBeVisible();
  // Nothing before the first game: no way round to the last.
  await expect(carousel.getByRole("button", { name: "Previous game" })).toHaveCount(0);
  const title = carousel.getByRole("heading", { level: 2 });
  const system = carousel.locator("[data-hero-system]");
  const first = (await title.textContent()) ?? "";

  await carousel.getByRole("button", { name: "Next game" }).click();
  await expect(title).not.toHaveText(first);
  await expect(carousel.getByRole("button", { name: "Previous game" })).toBeVisible();
  await carousel.getByRole("button", { name: "Next game" }).click();
  // The last: nothing after it.
  await expect(carousel.getByRole("button", { name: "Next game" })).toHaveCount(0);
  // The system's full name ("Super Nintendo"), never its short one ("SNES", "GB").
  const name = (await system.textContent()) ?? "";
  expect(name).not.toMatch(/^[A-Z0-9]{1,5}$/);
  expect(name.length).toBeGreaterThan(5);
  await page.screenshot({ path: "test-results/home-hero.png" });
});

test("the hero's Details opens the game's panel over Home, and closing it gives the focus back", async ({ page }) => {
  await withFeaturedGames(page);
  await page.goto("/");
  const title = (await hero(page).getByRole("heading", { level: 2 }).textContent()) ?? "";
  const details = hero(page).getByRole("button", { name: "Details" });
  await details.click();

  const panel = page.getByRole("dialog", { name: title });
  await expect(panel).toBeVisible();
  // Home, with the panel over it: never the system page.
  await expect(page).toHaveURL(/\/\?details=\d+$/);
  await expect(panel.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  // It opens at its top, title in view.
  await expect(panel.getByRole("heading", { name: title })).toBeInViewport();
  await page.screenshot({ path: "test-results/home-details.png" });

  await panel.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await expect(details).toBeFocused();
});

test("a Recently added card opens the game's details over Home", async ({ page }) => {
  await page.goto("/");
  const row = page.locator("section").filter({ has: page.getByRole("heading", { name: "Recently added" }) });
  const card = row.getByRole("button").filter({ hasText: "Stand-in Quest" });
  // The caption names the system in full.
  await expect(card).toContainText("Nintendo Entertainment System");
  await card.click();
  await expect(page.getByRole("dialog", { name: "Stand-in Quest" })).toBeVisible();
  await expect(page).toHaveURL(/\/\?details=\d+$/);
  // Back (the browser's) closes it, onto Home.
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
});

test("a system page's header shares the brand's line, its count beside the controls", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/system/?id=nes");
  const name = page.getByRole("heading", { name: "Nintendo Entertainment System", level: 1 });
  await expect(name).toBeVisible();
  const brand = await page.getByRole("link", { name: "SovEmu home" }).boundingBox();
  const heading = await name.boundingBox();
  const count = await page.locator("[data-game-count]").boundingBox();
  const controls = await page.getByRole("toolbar", { name: "Sort, filter and jump" }).boundingBox();
  if (!brand || !heading || !count || !controls) throw new Error("the header is not laid out");
  const middle = (b: { y: number; height: number }) => b.y + b.height / 2;
  // On the brand's line, after it.
  expect(Math.abs(middle(heading) - middle(brand))).toBeLessThan(4);
  expect(heading.x).toBeGreaterThan(brand.x + brand.width);
  // The count sits with the controls, just before them.
  expect(Math.abs(middle(count) - middle(controls))).toBeLessThan(4);
  expect(count.x + count.width).toBeLessThanOrEqual(controls.x);
  expect(controls.x - (count.x + count.width)).toBeLessThan(32);
  await expect(page.locator("[data-game-count]")).toHaveText("2 games");
  await page.screenshot({ path: "test-results/system-header.png" });
});
