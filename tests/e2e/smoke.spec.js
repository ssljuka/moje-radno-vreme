// Smoke test: stranica se učitava u WebKit-u na 375 px, JS modul se izvršava, bez grešaka u konzoli
import { test, expect } from '@playwright/test';

test('početna stranica se učitava', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/index.html');

  await expect(page).toHaveTitle('Moje radno vreme');
  await expect(page.locator('#app-title')).toHaveText('Moje radno vreme');
  expect(page.viewportSize().width).toBe(375);
  expect(errors).toEqual([]);
});
