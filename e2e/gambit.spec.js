import { expect, test } from '@playwright/test';

async function move(page, from, to) {
  await page.locator(`#board [data-square="${from}"]`).click();
  await page.locator(`#board [data-square="${to}"]`).click();
}

async function register(page, name) {
  await page.goto('/');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Password', { exact: true }).fill('demo-password-2026');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Rating progress' })).toBeVisible();
}

test('two invite players play to mate and reach a real review', async ({ browser, page }) => {
  const blackContext = await browser.newContext();
  try {
    const black = await blackContext.newPage();
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Rated matchmaking' })).toBeVisible();
    await page.getByRole('button', { name: 'Play a friend' }).click();
    await expect(page.getByLabel('Invite link')).toBeVisible();
    await black.goto(await page.getByLabel('Invite link').inputValue());
    await black.getByRole('button', { name: 'Join game' }).click();

    await move(page, 'f2', 'f3');
    await move(black, 'e7', 'e5');
    await move(page, 'g2', 'g4');
    await move(black, 'd8', 'h4');

    await expect(page.getByRole('heading', { name: 'Game review', exact: true })).toBeVisible();
    await expect(page.getByText('Black wins · checkmate')).toBeVisible();
    await expect(black.getByRole('heading', { name: 'Game review', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: /g4 · King safety/ })).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'Analyze this position' }).first().click();
    await expect(page.locator('#lines .line').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#evaluation-score')).not.toHaveText('–');
  } finally {
    await blackContext.close();
  }
});

test('rated pairing pauses engines and a finished match accepts one report', async ({ browser, page }) => {
  const other = await browser.newContext();
  try {
    const rival = await other.newPage();
    await register(page, 'GambitRook');
    await register(rival, 'GambitKnight');
    await page.getByRole('button', { name: /^Blitz 3\+2/ }).click();
    await rival.getByRole('button', { name: /^Blitz 3\+2/ }).click();
    await expect(page.getByRole('heading', { name: 'Rated game' }).first()).toBeVisible();
    await expect(rival.getByRole('heading', { name: 'Rated game' }).first()).toBeVisible();
    const study = await page.context().newPage();
    await study.goto('/index.html');
    await expect(study.getByText('Engine analysis is paused during your rated game.')).toBeVisible();
    await expect(study.getByRole('button', { name: 'Analyze position' })).toBeDisabled();
    const response = await page.request.post('/api/engines/lc0', { data: {} });
    expect(response.status()).toBe(409);

    await rival.getByRole('button', { name: 'Offer draw' }).click();
    await page.getByRole('button', { name: 'Accept draw' }).click();
    await expect(page.getByText(/Rating 1200/)).toBeVisible();
    await page.getByRole('button', { name: 'Submit report' }).click();
    await expect(page.getByText('Report submitted.')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Submit report' })).toBeDisabled();
  } finally {
    await other.close();
  }
});

test('mobile dashboard fits its viewport and password rotation revokes old credentials', async ({ page, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await register(page, 'GambitMobile');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const second = await browser.newContext();
  try {
    const signIn = await second.request.post('/api/account/login', {
      data: { name: 'GambitMobile', password: 'demo-password-2026' },
    });
    expect(signIn.ok()).toBeTruthy();
    await page.getByText('Account settings').click();
    await page.getByLabel('Current password').fill('demo-password-2026');
    await page.getByLabel('New password').fill('a-different-password');
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByText('Password changed. Other sessions were signed out.')).toBeVisible();
    expect(await (await second.request.get('/api/account')).json()).toBeNull();
  } finally {
    await second.close();
  }
});

test('training reveals a lesson answer and records an attempt', async ({ page }) => {
  await page.goto('/index.html#practice');
  await page.getByRole('button', { name: 'Calculate forcing moves' }).click();
  await page.getByLabel('Your move').selectOption('e1e8');
  await page.getByRole('button', { name: 'Reveal answer' }).click();
  await expect(page.getByText('You found the line. Re8#')).toBeVisible();
  await expect(page.getByText(/1 of 1 attempts matched/)).toBeVisible();
});

test('landing board plays legal moves, resets, and opens the opening in analysis', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: /^Rapid 10\+5/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText('Sign in or create an account to play rated Rapid.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  const board = page.getByRole('group', { name: 'Practice chessboard' });
  await expect(page.locator('#feature-status')).toHaveText('Black to move');
  await board.getByRole('button', { name: 'a7, black pawn' }).click();
  await board.getByRole('button', { name: 'a4', exact: true }).click();
  await expect(board.getByRole('button', { name: 'a7, black pawn' })).toBeVisible();
  await board.getByRole('button', { name: 'a7, black pawn' }).click();
  await board.getByRole('button', { name: 'a6', exact: true }).click();
  await expect(board.getByRole('button', { name: 'a6, black pawn' })).toBeVisible();
  await expect(page.locator('#feature-status')).toHaveText('White to move');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(board.getByRole('button', { name: 'a7, black pawn' })).toBeVisible();
  await expect(page.locator('#feature-status')).toHaveText('Black to move');
  await page.getByRole('link', { name: 'Explore a Ruy Lopez opening position' }).click();
  await expect(page.getByRole('button', { name: 'b5, white bishop' })).toBeVisible();
  await expect(page.locator('#position')).toHaveText('Black to move');
});
