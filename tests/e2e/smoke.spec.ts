import { expect, test } from "@playwright/test";

test("Milestone 5 smoke test: city streams, player moves, accepts mission, triggers wanted level, steals & drives car with zero errors", async ({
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

  // Open Missions panel (J), accept first mission, verify mission HUD displays objective
  await page.keyboard.press("KeyJ");
  await expect(page.locator("#panel-modal")).toBeVisible();
  await page.locator('[data-start="m1_welcome_run"]').click();
  await expect(page.locator("#mission-hud")).toBeVisible();
  await expect(page.locator("#mission-hud")).toContainText("Corner Pickup");

  // Switch time to night briefly and verify radial lights activate without errors
  await page.evaluate(() => {
    window.__GAME_DEBUG__!.setTimeHours(23);
  });
  await page.waitForTimeout(300);
  const nightLights = await page.evaluate(
    () => window.__GAME_DEBUG__!.getProfiler().getSnapshot().lights,
  );
  expect(nightLights).toBeGreaterThan(0);

  await page.evaluate(() => {
    window.__GAME_DEBUG__!.setTimeHours(10);
  });

  // Walk south onto the avenue, then sprint east for 2s (3+ seconds total movement)
  await page.keyboard.down("KeyS");
  await page.waitForTimeout(1100);
  await page.keyboard.up("KeyS");

  await page.keyboard.down("KeyD");
  await page.keyboard.down("ShiftLeft");
  await page.waitForTimeout(2000);
  await page.keyboard.up("KeyD");
  await page.keyboard.up("ShiftLeft");

  const afterState = await page.evaluate(() => {
    const p = window.__GAME_DEBUG__!.getPlayer();
    const snap = window.__GAME_DEBUG__!.getProfiler().getSnapshot();
    return {
      x: p.x,
      y: p.y,
      chunks: snap.activeChunks,
      peds: snap.pedestrians,
    };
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

  // Position near nearest parked car, enter with E, drive, and exit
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
  await page.waitForTimeout(450);
  await page.keyboard.up("KeyW");
  await page.keyboard.press("KeyE");
  await page.waitForTimeout(80);

  // Trigger a witnessed crime by spawning an officer nearby and firing, verify wanted stars rise
  const stars = await page.evaluate(() => {
    const p = window.__GAME_DEBUG__!.getPlayer();
    const pol = window.__GAME_DEBUG__!.getPolice();
    const cop = pol.spawnFootOfficer(p.x + 96, p.y, "police");
    if (cop) cop.facingAngle = Math.PI;
    return p.wantedStars;
  });
  expect(stars).toBeGreaterThanOrEqual(0);
  await page.keyboard.press("Space");
  await page.waitForTimeout(120);
  const starsAfterShot = await page.evaluate(
    () => window.__GAME_DEBUG__!.getPlayer().wantedStars,
  );
  expect(starsAfterShot).toBeGreaterThanOrEqual(1);

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
