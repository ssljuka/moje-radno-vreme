// T-08: pravi IndexedDB u WebKit-u (fake-indexeddb u unit testovima nije Safari).
// ST: upis -> reload stranice -> podaci postoje; atomski prekid godišnjeg bolovanjem.
import { test, expect } from '@playwright/test';

test('storage: upis preživljava reload i prekid je atomski (WebKit IndexedDB)', async ({ page }) => {
  await page.goto('/');
  const first = await page.evaluate(async () => {
    const { openDb } = await import('./storage/db.js');
    const { createRepository } = await import('./storage/repo.js');
    const repo = createRepository(await openDb(globalThis.indexedDB, 'e2e-storage'));
    await repo.setPrices({ regular: 100000, overtime: 150000, weekend: 180000 });
    const g = await repo.saveEntry({ type: 'godisnji', from: '2026-03-02', to: '2026-03-13' });
    const s = await repo.saveEntry({ type: 'bolovanje', from: '2026-03-04', to: '2026-03-06' }, { confirmInterruption: true });
    return { g: g.ok, s: s.ok, uuid: typeof g.entry.id };
  });
  expect(first).toEqual({ g: true, s: true, uuid: 'string' });

  await page.reload();
  const after = await page.evaluate(async () => {
    const { openDb } = await import('./storage/db.js');
    const { createRepository } = await import('./storage/repo.js');
    const repo = createRepository(await openDb(globalThis.indexedDB, 'e2e-storage'));
    const list = await repo.listEntries();
    return {
      prices: await repo.getPrices(),
      ranges: list.map((e) => `${e.type} ${e.from}–${e.to}`).sort(),
    };
  });
  expect(after).toEqual({
    prices: { regular: 100000, overtime: 150000, weekend: 180000 },
    ranges: ['bolovanje 2026-03-04–2026-03-06', 'godisnji 2026-03-02–2026-03-03'],
  });
});

test('backup -> restore u drugu bazu: podaci identični (TC-14.1, WebKit IndexedDB)', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(async () => {
    const { openDb } = await import('./storage/db.js');
    const { createRepository } = await import('./storage/repo.js');
    const { createBackup, serializeBackup, parseBackup } = await import('./core/backup.js');
    const a = createRepository(await openDb(globalThis.indexedDB, 'e2e-backup-a'));
    await a.setPrices({ regular: 100000, overtime: null, weekend: 180000 });
    await a.setBalance(2026, '13', '2');
    await a.saveEntry({ type: 'rad', date: '2026-03-04', start: 480, end: 1080 });
    await a.saveEntry({ type: 'godisnji', from: '2026-03-09', to: '2026-03-13' });
    const original = await a.exportAll();
    const parsed = parseBackup(serializeBackup(createBackup(original, '2026-11-29T00:00:00.000Z')));
    const b = createRepository(await openDb(globalThis.indexedDB, 'e2e-backup-b'));
    await b.replaceAll(parsed.data);
    const restored = await b.exportAll();
    const byId = (l) => [...l].sort((x, y) => (x.id < y.id ? -1 : 1));
    return { ok: parsed.ok, same: JSON.stringify({ ...restored, entries: byId(restored.entries) }) === JSON.stringify({ ...original, entries: byId(original.entries) }), n: restored.entries.length };
  });
  expect(r).toEqual({ ok: true, same: true, n: 2 });
});
