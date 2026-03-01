import { test, expect } from '@playwright/test';

test('host + player can complete first roguelike upgrade draft and continue', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const hostPage = await hostContext.newPage();
  const playerPage = await playerContext.newPage();

  const roomResponsePromise = hostPage.waitForResponse(
    resp => resp.url().includes('/api/create-room') && resp.request().method() === 'POST'
  );

  await hostPage.goto('/#/host');
  const roomResponse = await roomResponsePromise;
  const { roomId } = await roomResponse.json();
  expect(roomId).toMatch(/^[A-Z]{4}$/);

  await playerPage.goto(`/#/join/${roomId}`);
  await playerPage.getByPlaceholder('NEW CHARACTER NAME').fill(`pw-${Date.now().toString().slice(-6)}`);
  await playerPage.getByRole('button', { name: 'NEXT' }).click();
  await playerPage.getByRole('button', { name: 'SKIP SELFIE' }).click();

  await expect(hostPage.getByText('1 PLAYER JOINED')).toBeVisible();
  await hostPage.getByRole('button', { name: 'START RACE' }).click();

  await expect(playerPage.getByText(/LVL 1\/3/)).toBeVisible();

  await expect(playerPage.getByText('LEVEL BREAK')).toBeVisible({ timeout: 40_000 });
  const firstUpgrade = playerPage.locator('button').filter({ hasText: /(NEW\)|Edge Control|Powder Thrusters|Quick Pack|Trick Fever|Snack Magnet)/ }).first();
  await firstUpgrade.click();

  await Promise.race([
    playerPage.getByText('Pick locked in. Waiting for others...').waitFor({ state: 'visible', timeout: 6_000 }),
    playerPage.getByText(/LVL 2\/3/).waitFor({ state: 'visible', timeout: 20_000 }),
  ]);
  await expect(playerPage.getByText(/LVL 2\/3/)).toBeVisible({ timeout: 20_000 });

  await hostContext.close();
  await playerContext.close();
});
