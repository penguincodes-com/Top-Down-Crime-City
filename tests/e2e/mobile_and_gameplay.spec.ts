import { expect, test } from "@playwright/test";

test.describe("Mobile, Responsive, and Full Acceptance Flows", () => {
  test("Acceptance flow: new game, complete mission, trigger 3-star chase & arrest, save & reload", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(String(e)));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");
    await page.locator("#btn-new-game").click();
    await expect(page.locator("#game-hud")).toBeVisible();

    // 1. Accept & complete Mission 1 (Corner Pickup)
    await page.keyboard.press("KeyJ");
    await page.locator('[data-start="m1_welcome_run"]').click();
    await expect(page.locator("#mission-hud")).toContainText("Corner Pickup");

    await page.evaluate(() => {
      const p = window.__GAME_DEBUG__!.getPlayer();
      p.x = 71 * 32 + 16;
      p.y = 54 * 32 + 16;
    });
    await page.waitForTimeout(80);
    await page.evaluate(() => {
      const p = window.__GAME_DEBUG__!.getPlayer();
      p.x = 73 * 32 + 16;
      p.y = 54 * 32 + 16;
    });
    await page.waitForTimeout(80);
    await page.evaluate(() => {
      const p = window.__GAME_DEBUG__!.getPlayer();
      p.x = 59 * 32 + 16;
      p.y = 53 * 32 + 16;
    });
    await page.waitForTimeout(120);

    const postMissionState = await page.evaluate(() => ({
      cash: window.__GAME_DEBUG__!.getPlayer().cash,
      rep: window.__GAME_DEBUG__!.getPlayer().reputation,
      completed: window.__GAME_DEBUG__!.getMissions().getCompletedIds(),
    }));
    expect(postMissionState.completed).toContain("m1_welcome_run");
    expect(postMissionState.cash).toBe(600);
    expect(postMissionState.rep).toBe(10);

    // 2. Trigger 3-star chase -> verify roadblocks/cruisers spawn -> get arrested -> verify respawn & cash drop
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__!;
      const p = dbg.getPlayer();
      p.wantedStars = 3;
    });
    await page.waitForTimeout(1200);

    const chaseState = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__!;
      const pol = dbg.getPolice();
      const cruisers = [...dbg.getTraffic().pool.active].filter(
        (v) => v.isPolice && v.kind === "cruiser",
      );
      return {
        roadblocks: pol.roadblocks.length,
        cruisers: cruisers.length,
      };
    });
    expect(chaseState.cruisers).toBeGreaterThanOrEqual(2);
    expect(chaseState.roadblocks).toBeGreaterThanOrEqual(1);

    // Simulate player knocked down next to pursuing officer -> arrest
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__!;
      const p = dbg.getPlayer();
      p.hp = 0;
    });
    await page.waitForTimeout(150);

    const postArrest = await page.evaluate(() => {
      const p = window.__GAME_DEBUG__!;
      return {
        stars: p.getPlayer().wantedStars,
        cash: p.getPlayer().cash,
        hp: p.getPlayer().hp,
      };
    });
    expect(postArrest.stars).toBe(0);
    expect(postArrest.hp).toBe(100);
    expect(postArrest.cash).toBeLessThan(600);

    // 3. Test rain weather & night performance metrics
    await page.evaluate(() => {
      window.__GAME_DEBUG__!.setWeather("rain");
      window.__GAME_DEBUG__!.setTimeHours(22.5);
    });
    await page.waitForTimeout(1200);

    const perf = await page.evaluate(() =>
      window.__GAME_DEBUG__!.getProfiler().getSnapshot(),
    );
    console.log("PERF_SNAPSHOT", JSON.stringify(perf));
    expect(perf.drawCalls).toBeLessThan(150);
    expect(perf.simTimeMs).toBeLessThan(8);

    // 4. Save and reload without losing progress
    await page.evaluate(() => {
      window.__GAME_DEBUG__!.saveNow();
    });
    await page.reload();
    await expect(page.locator("#btn-continue-game")).toBeEnabled();
    await page.locator("#btn-continue-game").click();

    const reloaded = await page.evaluate(() => ({
      cash: window.__GAME_DEBUG__!.getPlayer().cash,
      completed: window.__GAME_DEBUG__!.getMissions().getCompletedIds(),
    }));
    expect(reloaded.cash).toBe(postArrest.cash);
    expect(reloaded.completed).toContain("m1_welcome_run");
    expect(errors).toEqual([]);
  });

  test("Mobile portrait 360x780 shows touch controls and hides them on keyboard input", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 360, height: 780 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));

    await page.goto("/");
    await page.locator("#btn-new-game").click();

    await expect(page.locator("#touch-controls")).toBeVisible();
    await expect(page.locator("#hud-minimap")).toBeVisible();

    // Verify HUD minimap stays inside 360px portrait viewport
    const box = await page.locator("#hud-minimap").boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(360);

    // Press keyboard key -> touch controls automatically hide
    await page.keyboard.press("KeyW");
    await expect(page.locator("#touch-controls")).toBeHidden();

    // Touch screen -> touch controls reappear
    await page.dispatchEvent("#game-container", "touchstart");
    await expect(page.locator("#touch-controls")).toBeVisible();

    // Also test landscape 1280x720 scaling
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(150);
    const canvasBox = await page
      .locator("#game-container canvas")
      .boundingBox();
    expect(canvasBox).not.toBeNull();
    expect(canvasBox!.width).toBeGreaterThan(600);

    expect(errors).toEqual([]);
    await context.close();
  });
});
