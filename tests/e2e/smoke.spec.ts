import { expect, test } from "@playwright/test";

test("3D broad-world smoke test: Main menu, full HUD & minimap, camera views, gameplay, save & reload continue with zero errors", async ({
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
  await expect(page.locator("#btn-new-game")).toBeVisible({ timeout: 10000 });
  await page.locator("#btn-new-game").click();

  await expect(page.locator("#game-hud")).toBeVisible();
  await expect(page.locator("#hud-minimap")).toBeVisible();

  const initialPos = await page.evaluate(() => {
    const p = window.__GAME_DEBUG__!.getPlayer();
    return { x: p.x, y: p.y };
  });

  // Toggle F3 debug overlay & cycle 3D camera mode (V)
  await page.keyboard.press("F3");
  await expect(page.locator("#debug-overlay")).toBeVisible();
  await page.keyboard.press("KeyV");
  await page.waitForTimeout(80);
  await page.keyboard.press("KeyV");
  await page.keyboard.press("KeyV");

  // Open Missions panel (J), accept first mission, verify mission HUD displays objective
  await page.keyboard.press("KeyJ");
  await expect(page.locator("#panel-modal")).toBeVisible();
  await page.locator('[data-start="m1_welcome_run"]').click();
  await expect(page.locator("#mission-hud")).toBeVisible();
  await expect(page.locator("#mission-hud")).toContainText("Corner Pickup");

  // Switch time to night briefly and verify radial lights activate
  await page.evaluate(() => {
    window.__GAME_DEBUG__!.setTimeHours(23);
  });
  await page.waitForTimeout(250);
  const nightLights = await page.evaluate(
    () => window.__GAME_DEBUG__!.getProfiler().getSnapshot().lights,
  );
  expect(nightLights).toBeGreaterThan(0);

  await page.evaluate(() => {
    window.__GAME_DEBUG__!.setTimeHours(10);
  });

  // Walk south onto the avenue, then sprint east for ~2s (3s movement)
  await page.keyboard.down("KeyS");
  await page.waitForTimeout(1100);
  await page.keyboard.up("KeyS");

  await page.keyboard.down("KeyD");
  await page.keyboard.down("ShiftLeft");
  await page.waitForTimeout(1900);
  await page.keyboard.up("KeyD");
  await page.keyboard.up("ShiftLeft");

  const afterState = await page.evaluate(() => {
    const p = window.__GAME_DEBUG__!.getPlayer();
    const snap = window.__GAME_DEBUG__!.getProfiler().getSnapshot();
    return { x: p.x, y: p.y, chunks: snap.activeChunks };
  });

  expect(afterState.x).toBeGreaterThan(initialPos.x + 120);
  expect(afterState.y).toBeGreaterThan(initialPos.y + 60);
  expect(afterState.chunks).toBeGreaterThan(4);

  // Switch to pistol (Q) and fire a shot (Space)
  await page.keyboard.press("KeyQ");
  await page.waitForTimeout(80);
  await page.keyboard.press("Space");
  await page.waitForTimeout(80);
  const pistolAmmo = await page.evaluate(
    () => window.__GAME_DEBUG__!.getPlayer().weapons[1]!.ammoInMag,
  );
  expect(pistolAmmo).toBe(11);

  // Enter nearest parked car with E, drive, and exit
  await page.evaluate(() => {
    const p = window.__GAME_DEBUG__!.getPlayer();
    const vehicles = [...window.__GAME_DEBUG__!.getTraffic().pool.active];
    const parked = vehicles.find((v) => v.isParked) ?? vehicles[0];
    if (parked) {
      p.x = parked.x;
      p.y = parked.y + 24;
    }
  });
  await page.keyboard.press("KeyE");
  await page.waitForTimeout(80);
  const inCar = await page.evaluate(
    () => window.__GAME_DEBUG__!.getPlayer().vehicleId !== null,
  );
  expect(inCar).toBe(true);

  await page.keyboard.down("KeyW");
  await page.waitForTimeout(400);
  await page.keyboard.up("KeyW");
  await page.keyboard.press("KeyE");
  await page.waitForTimeout(80);

  // Trigger witnessed crime and verify wanted stars rise
  await page.evaluate(() => {
    const p = window.__GAME_DEBUG__!.getPlayer();
    const pol = window.__GAME_DEBUG__!.getPolice();
    const cop = pol.spawnFootOfficer(p.x + 96, p.y, "police");
    if (cop) cop.facingAngle = Math.PI;
  });
  await page.keyboard.press("Space");
  await page.waitForTimeout(120);
  const starsAfterShot = await page.evaluate(
    () => window.__GAME_DEBUG__!.getPlayer().wantedStars,
  );
  expect(starsAfterShot).toBeGreaterThanOrEqual(1);

  // Earn cash, pause via Escape, save game, reload page, Continue, verify persisted cash!
  await page.evaluate(() => {
    window.__GAME_DEBUG__!.getPlayer().cash = 777;
  });
  await page.keyboard.press("Escape");
  await expect(page.locator("#btn-save-game")).toBeVisible();
  await page.locator("#btn-save-game").click();

  await page.reload();
  await expect(page.locator("#btn-continue-game")).toBeEnabled({
    timeout: 10000,
  });
  await page.locator("#btn-continue-game").click();
  await expect(page.locator("#hud-cash")).toContainText("$777");

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
