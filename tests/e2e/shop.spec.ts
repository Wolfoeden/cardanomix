import { expect, test } from "@playwright/test";

test("shows the merch shop and both collections", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Official Cardano & Midnight merch." })).toBeVisible();
  await page.goto("/cardano");
  await expect(page.getByRole("heading", { name: "Cardano" })).toBeVisible();
  await page.goto("/midnight");
  await expect(page.getByRole("heading", { name: "Midnight" })).toBeVisible();
  await page.goto("/rechtliches");
  await expect(page.getByRole("heading", { name: "Impressum" })).toBeVisible();
});
