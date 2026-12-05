// The Account screen, which the avatar in the dock opens: who is signed in and the facts about the
// account, this browser and its server (`me`, `buildInfo`), and this browser's settings.

import { expect, type Page, test } from "@playwright/test";

/** A fact's value, by its label. */
const fact = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).locator("xpath=following-sibling::span[1]");

test("the avatar opens the Account screen, with the account and this device", async ({ page }) => {
  await page.goto("/");
  // The dock's entry is a link now, not a menu.
  await page.getByRole("navigation", { name: "Main navigation" }).first().getByRole("link", { name: "admin" }).click();
  await expect(page).toHaveURL(/\/account\/$/);
  await expect(page.getByRole("heading", { name: "Account", level: 1 })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Profile" })).toHaveAttribute("aria-selected", "true");

  const identity = page.getByRole("region", { name: "Signed in as" });
  await expect(identity.getByText("admin", { exact: true })).toBeVisible();
  await expect(identity.getByText("Admin", { exact: true })).toBeVisible();
  await expect(identity.getByRole("button", { name: "Sign in a TV" })).toBeEnabled();
  await expect(identity.getByRole("button", { name: "Sign out" })).toBeVisible();

  // Answered by the server, not left loading or failed.
  await expect(fact(page, "Member since")).toHaveText(/^\d{1,2} \w{3} \d{4}$/);
  await expect(fact(page, "Saves")).not.toHaveText(/…|Unavailable/);
  await expect(fact(page, "Server version")).not.toHaveText(/…|Unavailable/);
  await expect(fact(page, "Server uptime")).toHaveText(/minute|hour|day/);
  await expect(fact(page, "Device")).toHaveText(/^Chrome on /);
  await expect(fact(page, "Server")).toHaveText(new URL(page.url()).origin);
  await page.screenshot({ path: "test-results/account-profile.png" });
});

test("Settings keeps its tab in the URL, and its switches change in place", async ({ page }) => {
  await page.goto("/account/?tab=settings");
  await expect(page.getByRole("tab", { name: "Settings" })).toHaveAttribute("aria-selected", "true");

  // Music is off until this browser turns it on (only the TV apps play it unasked), and its volume
  // shows only while it is on, starting at three quarters.
  const music = page.getByRole("switch", { name: "Music" });
  const volume = page.getByRole("slider", { name: "Music volume" });
  await expect(music).toHaveAttribute("aria-checked", "false");
  await expect(volume).toHaveCount(0);
  await music.click();
  await expect(music).toHaveAttribute("aria-checked", "true");
  await expect(volume).toHaveAttribute("aria-valuenow", "75");
  await volume.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(volume).toHaveAttribute("aria-valuenow", "70");
  await expect(page.getByText("70%", { exact: true })).toBeVisible();

  // No screensaver of its own: the device's takes over.
  await expect(page.getByRole("button", { name: "Screensaver" })).toHaveCount(0);

  await page.getByRole("button", { name: "Display filters" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.screenshot({ path: "test-results/account-settings.png" });
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: "Profile" }).click();
  await expect(page).toHaveURL(/\/account\/$/);
});
