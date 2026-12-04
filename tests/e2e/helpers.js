// Zajednički E2E pomoćnici: zamena „danas“, pristup bazi aplikacije bez eval-a, praćenje grešaka u konzoli.
import { expect } from '@playwright/test';

export const TODAY = '2026-11-29';

export async function setupPage(page, today = TODAY) {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  await page.addInitScript((t) => {
    globalThis.__MRV_TODAY__ = t;
    globalThis.__testRepo = async () => {
      const base = globalThis.location.origin;
      const { openDb } = await import(`${base}/storage/db.js`);
      const { createRepository } = await import(`${base}/storage/repo.js`);
      return createRepository(await openDb(globalThis.indexedDB));
    };
  }, today);
}

export const expectNoConsoleErrors = (page) => expect(page.errors).toEqual([]);

// Obične funkcije koje Playwright izvršava u stranici (page.evaluate ne zavisi od CSP stranice)
export const repoIn = (page, fn, arg) => page.evaluate(fn, arg);
export const listEntries = (page) => repoIn(page, async () => (await globalThis.__testRepo()).listEntries());
