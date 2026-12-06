import { expect, test } from '@playwright/test';

test.describe('Formosa GP Bade Edition E2E Verification', () => {
  test('renders 3D garage with 9 vehicles, switches track/weather, drives and accelerates with zero console errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('./');
    await expect(page.locator('#game-canvas')).toBeVisible();
    await expect(page.locator('.vehicle-card')).toHaveCount(9);

    // Customize Taiwan license plate and select Bade Pond circuit + Free Roam + Low quality for SwiftShader
    await page.fill('#plate-input', 'BADE-999');
    await page.click('[data-track="bade-pond"]');
    await page.click('[data-mode="free-roam"]');
    await page.click('[data-weather="night"]');
    await page.click('[data-quality="low"]');
    await page.click('#btn-start-game');

    await expect(page.locator('#hud-overlay')).toBeVisible();
    await expect(page.locator('#hud-plate')).toHaveText('BADE-999');

    // Hold throttle (W) + Nitro (ShiftLeft) and poll until Rapier3D accelerates car past 15 km/h
    await page.keyboard.down('KeyW');
    await page.keyboard.down('ShiftLeft');
    await expect
      .poll(
        async () =>
          page.evaluate(
            () =>
              (
                window as unknown as {
                  __FORMOSA_GP__: { getState: () => { speedKmh: number } };
                }
              ).__FORMOSA_GP__.getState().speedKmh
          ),
        { timeout: 12_000 }
      )
      .toBeGreaterThan(15);
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');

    const state = await page.evaluate(() => {
      return (
        window as unknown as {
          __FORMOSA_GP__: {
            getState: () => {
              speedKmh: number;
              inMenu: boolean;
              buildingCount: number;
              nitroFuel: number;
            };
          };
        }
      ).__FORMOSA_GP__.getState();
    });

    expect(state.inMenu).toBe(false);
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

    await pageA.waitForTimeout(900);

    const stateA = await pageA.evaluate(() => {
      return (window as unknown as { __FORMOSA_GP__: { getState: () => { roomCode: string; peerCount: number } } }).__FORMOSA_GP__.getState();
    });
    const stateB = await pageB.evaluate(() => {
      return (window as unknown as { __FORMOSA_GP__: { getState: () => { roomCode: string; peerCount: number } } }).__FORMOSA_GP__.getState();
    });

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
    await expect(page.locator('#touch-controls')).toHaveClass(/hidden/);

    await page.click('[data-track="danan-guangfeng"]');
    await page.click('[data-mode="free-roam"]');
    await page.click('[data-weather="sunset"]');
    await page.click('[data-quality="low"]');
    await page.click('#btn-start-game');

    await expect(page.locator('#touch-controls')).toBeVisible();

    const boxes = await page.evaluate(() => {
      const rect = (sel: string) => {
        const el = document.querySelector(sel)!;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, w: r.width, h: r.height };
      };
      return {
        topLeft: rect('.hud-top .hud-card:first-child'),
        topRight: rect('.hud-top .hud-card:last-child'),
        minimap: rect('#minimap-canvas'),
        speedometer: rect('.speedometer'),
        gasBtn: rect('#touch-gas'),
        leftBtn: rect('#touch-left'),
      };
    });

    expect(boxes.topLeft.bottom).toBeLessThan(boxes.minimap.y);
    expect(boxes.topRight.bottom).toBeLessThan(boxes.speedometer.y);
    expect(boxes.minimap.bottom).toBeLessThan(boxes.leftBtn.y);
    expect(boxes.speedometer.bottom).toBeLessThan(boxes.gasBtn.y);

    // Hold #touch-gas via touch PointerEvent and verify acceleration without text selection
    await page.locator('#touch-gas').dispatchEvent('pointerdown', {
      pointerId: 1,
      pointerType: 'touch',
    });
    await expect
      .poll(
        async () =>
          page.evaluate(
            () =>
              (
                window as unknown as {
                  __FORMOSA_GP__: { getState: () => { speedKmh: number } };
                }
              ).__FORMOSA_GP__.getState().speedKmh
          ),
        { timeout: 12_000 }
      )
      .toBeGreaterThan(10);

    const selectedText = await page.evaluate(() => window.getSelection()?.toString() ?? '');
    expect(selectedText).toBe('');

    await page.locator('#touch-gas').dispatchEvent('pointerup', {
      pointerId: 1,
      pointerType: 'touch',
    });
    expect(errors).toEqual([]);
    await mobileCtx.close();
  });
});
