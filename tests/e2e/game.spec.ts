import { expect, test } from '@playwright/test';

type WindowApi = {
  __FORMOSA_GP__: {
    getState: () => {
      track: string;
      mode: string;
      weather: string;
      quality: string;
      cameraMode: string;
      inSplash: boolean;
      isPaused: boolean;
      inMenu: boolean;
      vehicleId: string;
      plateText: string;
      speedKmh: number;
      nitroFuel: number;
      buildingCount: number;
      roomCode: string | null;
      peerCount: number;
    };
    setQuality: (q: 'high' | 'medium' | 'low') => void;
  };
};

test.describe('Formosa GP v3.0 · 八德狂飆 E2E Verification', () => {
  test('renders live-3D splash, 5-tab hub, 5 cameras incl. cockpit, switches track/plate, and drives with zero errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('./');
    await expect(page.locator('#game-canvas')).toBeVisible();
    await expect(page.locator('#br-splash')).toBeVisible();

    // Launch directly from 3D Splash -> Frosted HUD
    await page.click('#btn-splash-start');
    await expect(page.locator('#hud-overlay')).toBeVisible();
    await expect(page.locator('#br-splash')).toHaveClass(/hidden/);

    // Open 5-Tab Pause Hub
    await page.click('#btn-open-pause');
    await expect(page.locator('#pause-modal')).toBeVisible();

    // Tab 5 Settings -> choose Low quality for fast SwiftShader physics
    await page.click('.hub-tab[data-hub-tab="settings"]');
    await page.click('#pause-modal [data-quality="low"]');

    // Tab 2 Garage -> verify 9 vehicles & customize plate
    await page.click('.hub-tab[data-hub-tab="garage"]');
    await expect(page.locator('.vehicle-item')).toHaveCount(9);
    await page.fill('#plate-input', 'BADE-999');

    // Tab 1 Mode -> switch to Bade Pond & Night weather
    await page.click('.hub-tab[data-hub-tab="mode"]');
    await page.click('#pause-modal [data-track="bade-pond"]');
    await page.click('#pause-modal [data-weather="night"]');
    await expect
      .poll(
        async () =>
          page.evaluate(() => (window as unknown as WindowApi).__FORMOSA_GP__.getState().track),
        { timeout: 10_000 }
      )
      .toBe('bade-pond');

    await page.click('#btn-resume-drive');
    await expect(page.locator('#pause-modal')).toHaveClass(/hidden/);

    // Cycle through all 5 cameras (chase -> far-chase -> hood -> bumper -> cockpit -> chase)
    const expectedModes = ['far-chase', 'hood', 'bumper', 'cockpit', 'chase'];
    for (const expected of expectedModes) {
      await page.keyboard.press('KeyC');
      const cam = await page.evaluate(
        () => (window as unknown as WindowApi).__FORMOSA_GP__.getState().cameraMode
      );
      expect(cam).toBe(expected);
      if (expected === 'cockpit') {
        await expect(page.locator('body')).toHaveClass(/cockpit-mode/);
        await expect(page.locator('#hud-speedo')).toHaveCSS('opacity', '0');
      }
    }

    // Hold throttle (W) + Nitro (ShiftLeft) and verify acceleration + Nitro draw + >= 200 buildings
    await page.keyboard.down('KeyW');
    await page.keyboard.down('ShiftLeft');
    await expect
      .poll(
        async () =>
          page.evaluate(
            () => (window as unknown as WindowApi).__FORMOSA_GP__.getState().speedKmh
          ),
        { timeout: 12_000 }
      )
      .toBeGreaterThan(15);
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');

    const state = await page.evaluate(() =>
      (window as unknown as WindowApi).__FORMOSA_GP__.getState()
    );
    expect(state.inMenu).toBe(false);
    expect(state.plateText).toBe('BADE-999');
    expect(state.speedKmh).toBeGreaterThan(15);
    expect(state.buildingCount).toBeGreaterThanOrEqual(200);
    expect(state.nitroFuel).toBeLessThan(100);
    expect(errors).toEqual([]);
  });

  test('connects two browser tabs in the same room via local BroadcastChannel transport', async ({
    context,
  }) => {
    const pageA = await context.newPage();
    const pageB = await context.newPage();

    await pageA.goto('./?room=E2ETST&transport=local');
    await pageB.goto('./?room=E2ETST&transport=local');

    await pageA.waitForFunction(() => Boolean((window as unknown as WindowApi).__FORMOSA_GP__));
    await pageB.waitForFunction(() => Boolean((window as unknown as WindowApi).__FORMOSA_GP__));

    await expect
      .poll(
        async () =>
          pageA.evaluate(
            () => (window as unknown as WindowApi).__FORMOSA_GP__?.getState().peerCount ?? 0
          ),
        { timeout: 20_000 }
      )
      .toBeGreaterThanOrEqual(1);

    const stateA = await pageA.evaluate(() =>
      (window as unknown as WindowApi).__FORMOSA_GP__.getState()
    );
    const stateB = await pageB.evaluate(() =>
      (window as unknown as WindowApi).__FORMOSA_GP__.getState()
    );

    expect(stateA.roomCode).toBe('E2ETST');
    expect(stateB.roomCode).toBe('E2ETST');
    expect(stateA.peerCount).toBeGreaterThanOrEqual(1);
    expect(stateB.peerCount).toBeGreaterThanOrEqual(1);
  });

  test('renders non-overlapping HUD on mobile landscape (812x375) and accelerates via touch hold without text selection', async ({
    browser,
  }) => {
    const mobileCtx = await browser.newContext({
      viewport: { width: 812, height: 375 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await mobileCtx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('./');
    await expect(page.locator('#hud-overlay')).toHaveClass(/hidden/);
    await page.click('#btn-splash-start');
    await expect(page.locator('#touch-controls')).toBeVisible();

    await page.evaluate(() =>
      (window as unknown as WindowApi).__FORMOSA_GP__.setQuality('low')
    );

    const boxes = await page.evaluate(() => {
      const rect = (sel: string) => {
        const el = document.querySelector(sel)!;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, w: r.width, h: r.height };
      };
      return {
        topLeft: rect('.hud-top-left'),
        topRight: rect('.hud-top-right'),
        minimap: rect('#minimap-canvas'),
        speedometer: rect('#hud-speedo'),
        gasBtn: rect('#touch-throttle'),
        leftBtn: rect('#touch-left'),
      };
    });

    expect(boxes.topLeft.bottom).toBeLessThan(boxes.minimap.y);
    expect(boxes.topRight.bottom).toBeLessThan(boxes.speedometer.y);
    expect(boxes.minimap.bottom).toBeLessThan(boxes.leftBtn.y);
    expect(boxes.speedometer.bottom).toBeLessThan(boxes.gasBtn.y);

    // Hold #touch-throttle via touch PointerEvent and verify acceleration without text selection
    await page.locator('#touch-throttle').dispatchEvent('pointerdown', {
      pointerId: 1,
      pointerType: 'touch',
    });
    await expect
      .poll(
        async () =>
          page.evaluate(
            () => (window as unknown as WindowApi).__FORMOSA_GP__.getState().speedKmh
          ),
        { timeout: 12_000 }
      )
      .toBeGreaterThan(10);

    const selectedText = await page.evaluate(() => window.getSelection()?.toString() ?? '');
    expect(selectedText).toBe('');

    await page.locator('#touch-throttle').dispatchEvent('pointerup', {
      pointerId: 1,
      pointerType: 'touch',
    });
    expect(errors).toEqual([]);
    await mobileCtx.close();
  });
});
