// T-08 robusnost u pravom WebKit-u: nesiguran http:// origin (kao iPhone preko lokalne mreže pre HTTPS-a)
// i dve kartice nad istom bazom. Fajlove za nesiguran origin servira sam Playwright (page.route),
// pa se ništa ne izlaže mreži.
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const INSECURE = 'http://moje-radno-vreme.test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };

async function serveInsecure(page) {
  await page.route(`${INSECURE}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    const file = path.normalize(path.join(SRC, pathname === '/' ? 'index.html' : pathname));
    if (!file.startsWith(SRC)) return route.fulfill({ status: 403 });
    try {
      const body = await readFile(file);
      return route.fulfill({ status: 200, body, contentType: TYPES[path.extname(file)] ?? 'application/octet-stream' });
    } catch {
      return route.fulfill({ status: 404 });
    }
  });
}

test('iPhone preko http:// (nesiguran origin): ID rezerva radi, IndexedDB radi, navigator.storage ne postoji', async ({ page }) => {
  await serveInsecure(page);
  await page.goto(`${INSECURE}/`);
  const r = await page.evaluate(async () => {
    const { openDb } = await import('./storage/db.js');
    const { createRepository } = await import('./storage/repo.js');
    const repo = createRepository(await openDb(globalThis.indexedDB, 'e2e-insecure'));
    const saved = await repo.saveEntry({ type: 'rad', date: '2026-03-04', start: 480, end: 960 });
    return {
      secure: globalThis.isSecureContext,
      randomUUID: typeof globalThis.crypto.randomUUID,
      storageApi: typeof globalThis.navigator.storage,
      ok: saved.ok,
      id: saved.entry?.id,
      count: (await repo.listEntries()).length,
    };
  });
  expect(r).toMatchObject({ secure: false, randomUUID: 'undefined', ok: true, count: 1 });
  expect(r.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  // Nalaz za T-16: bez HTTPS-a nema navigator.storage, pa ni persist() (trajno čuvanje); zabeleženo u status.md
  expect(r.storageApi).toBe('undefined');
});

test('secure origin (127.0.0.1): navigator.storage.persist postoji (osnova za T-16)', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(() => ({
    secure: globalThis.isSecureContext,
    persist: typeof globalThis.navigator.storage?.persist,
    estimate: typeof globalThis.navigator.storage?.estimate,
  }));
  expect(r).toEqual({ secure: true, persist: 'function', estimate: 'function' });
});

test('dve kartice: istovremeni preklapajući upisi -> tačno jedan uspeva', async ({ context }) => {
  const [p1, p2] = [await context.newPage(), await context.newPage()];
  await Promise.all([p1.goto('/'), p2.goto('/')]);
  const open = (p) => p.evaluate(async () => {
    const { openDb } = await import('./storage/db.js');
    const { createRepository } = await import('./storage/repo.js');
    globalThis.repo = createRepository(await openDb(globalThis.indexedDB, 'e2e-two-tabs'));
  });
  await Promise.all([open(p1), open(p2)]);

  const save = (p, start, end) => p.evaluate(([s, e]) =>
    globalThis.repo.saveEntry({ type: 'rad', date: '2026-03-04', start: s, end: e }).then((r) => r.ok ? 'ok' : r.code), [start, end]);
  const results = await Promise.all([save(p1, 480, 720), save(p2, 600, 840)]);
  expect(results.sort()).toEqual(['WORK_OVERLAP', 'ok']);
  expect(await p2.evaluate(() => globalThis.repo.listEntries().then((l) => l.length))).toBe(1);
});

test('dve kartice: nova verzija baze u drugoj kartici zatvara staru vezu (nije blokirano)', async ({ context }) => {
  const [p1, p2] = [await context.newPage(), await context.newPage()];
  await Promise.all([p1.goto('/'), p2.goto('/')]);
  await p1.evaluate(async () => {
    const { openDb } = await import('./storage/db.js');
    const { createRepository } = await import('./storage/repo.js');
    globalThis.repo = createRepository(await openDb(globalThis.indexedDB, 'e2e-upgrade'));
    await globalThis.repo.saveEntry({ type: 'rad', date: '2026-03-04', start: 480, end: 960 });
  });

  const upgrade = await p2.evaluate(() => new Promise((resolve) => {
    const events = [];
    const req = globalThis.indexedDB.open('e2e-upgrade', 2);
    req.onupgradeneeded = () => events.push('upgrade');
    req.onblocked = () => events.push('blocked');
    req.onsuccess = () => {
      const r = req.result.transaction('entries').objectStore('entries').count();
      r.onsuccess = () => resolve({ events, version: req.result.version, count: r.result });
    };
    req.onerror = () => resolve({ events, error: req.error.name });
  }));
  expect(upgrade).toEqual({ events: ['upgrade'], version: 2, count: 1 });

  const stale = await p1.evaluate(() => globalThis.repo.listEntries().then(() => 'ok', (e) => e.name));
  expect(stale).toBe('InvalidStateError');
});
