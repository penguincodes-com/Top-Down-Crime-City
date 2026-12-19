import { expect, test } from "@playwright/test";

test("Milestone 1 smoke test: game boots, renders canvas, and moves player with zero errors", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });
  page.on("response", (res) => {
    if (res.status() >= 400) {
      consoleErrors.push(`HTTP ${res.status()} on ${res.url()}`);
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });

  await page.goto("/");

  const canvas = page.locator("#game-container canvas");
  await expect(canvas).toBeVisible({ timeout: 10000 });

  await page.waitForFunction(
    () => Boolean(window.__GAME_DEBUG__?.getPlayer()),
    null,
    {
      timeout: 10000,
    },
  );

  const initialPos = await page.evaluate(() => {
    const p = window.__GAME_DEBUG__!.getPlayer();
    return { x: p.x, y: p.y };
  });

  // Toggle F3 debug overlay
  await page.keyboard.press("F3");
  await expect(page.locator("#debug-overlay")).toBeVisible();

  // Hold D + Shift for ~1.5s, then W for ~1.5s (3 seconds total movement)
  await page.keyboard.down("KeyD");
  await page.keyboard.down("ShiftLeft");
  await page.waitForTimeout(1500);
  await page.keyboard.up("KeyD");
  await page.keyboard.up("ShiftLeft");

  await page.keyboard.down("KeyW");
  await page.waitForTimeout(1500);
  await page.keyboard.up("KeyW");

  const afterPos = await page.evaluate(() => {
    const p = window.__GAME_DEBUG__!.getPlayer();
    return { x: p.x, y: p.y };
  });

  expect(afterPos.x).toBeGreaterThan(initialPos.x + 80);
  expect(afterPos.y).toBeLessThan(initialPos.y - 60);
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
