// T-16: PWA u WebKit-u — offline posle prvog učitavanja (TC-15.1, simulirano), manifest i ikonice,
// CSP blokira ubačenu skriptu, status trajnog čuvanja. Pravi iPhone (dodavanje na početni ekran) je T-17.
import { test, expect } from '@playwright/test';
import { setupPage } from './helpers.js';

test('TC-15.1 (simulirano) offline posle prvog učitavanja: aplikacija se otvara i unos se snima', async ({ page, context }) => {
  await setupPage(page);
  await page.goto('/');
  // Čekaj da SW preuzme stranicu (prva poseta instalira keš)
  await page.evaluate(async () => {
    await globalThis.navigator.serviceWorker.ready;
    if (!globalThis.navigator.serviceWorker.controller) {
      await new Promise((r) => globalThis.navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
    }
  });
  const cached = await page.evaluate(async () => (await (await globalThis.caches.open((await globalThis.caches.keys())[0])).keys()).length);
  expect(cached).toBeGreaterThan(30);

  await context.setOffline(true);
  // Pravo ponovno učitavanje (ne samo promena hash-a): bez keša bi ovde pukla mreža
  await page.goto('/#/unos');
  await page.reload();
  expect(await page.evaluate(() => globalThis.navigator.onLine)).toBe(false);
  await expect(page.getByRole('heading', { name: 'Novi unos' })).toBeVisible();
  await page.getByLabel('Datum').fill('2026-03-04');
  await page.getByLabel('Početak').fill('08:00');
  await page.getByLabel('Kraj').fill('16:00');
  await page.getByRole('button', { name: 'Sačuvaj' }).click();
  await expect(page.getByRole('status')).toContainText('Snimljeno.');
  await page.goto('/#/mesec/2026-03');
  await expect(page.locator('#entry-list li')).toHaveCount(1);
  await context.setOffline(false);
  expect(page.errors).toEqual([]);
});

test('manifest i ikonice se serviraju; stranica ih povezuje', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const m = await (await request.get(href)).json();
  expect(m.short_name).toBe('Radno vreme');
  for (const icon of [...m.icons.map((i) => i.src), 'icons/apple-touch-icon.png']) {
    const res = await request.get(`/${icon}`);
    expect(res.status(), icon).toBe(200);
    expect(res.headers()['content-type']).toBe('image/png');
  }
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', './icons/apple-touch-icon.png');
});

test('CSP: ubačena inline skripta se ne izvršava (zaštita od XSS-a)', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(() => new Promise((resolve) => {
    let violation = null;
    globalThis.document.addEventListener('securitypolicyviolation', (e) => {
      violation = e.violatedDirective;
    });
    const s = globalThis.document.createElement('script');
    s.textContent = 'globalThis.__xss = 1;';
    globalThis.document.body.append(s);
    setTimeout(() => resolve({ ran: globalThis.__xss === 1, violation }), 200);
  }));
  expect(r.ran).toBe(false);
  expect(r.violation).toMatch(/script-src/);
});

test('Podaci: prikazan status trajnog čuvanja', async ({ page }) => {
  await setupPage(page);
  await page.goto('/#/podaci');
  await expect(page.locator('#persistence')).toHaveText(/zaštićeni od automatskog brisanja|nije potvrdio trajno čuvanje/);
  expect(page.errors).toEqual([]);
});

test('offline: nepoznata adresa unutar aplikacije otvara aplikaciju, ne grešku browser-a', async ({ page, context }) => {
  await setupPage(page);
  await page.goto('/');
  await page.evaluate(async () => {
    await globalThis.navigator.serviceWorker.ready;
    if (!globalThis.navigator.serviceWorker.controller) {
      await new Promise((r) => globalThis.navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
    }
  });
  await context.setOffline(true);
  await page.goto('/nepostojeca-strana');
  await expect(page.locator('#dashboard')).toBeVisible();
  await context.setOffline(false);
});
