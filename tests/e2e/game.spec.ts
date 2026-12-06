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
});
