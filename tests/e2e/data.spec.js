// T-15: ekran Podaci — export (REQ-13), backup / restore (REQ-14), import CSV (REQ-16). WebKit, 375×667.
// Tehnike: UC (fixture u praznu aplikaciju, round-trip backup-a kroz UI), EP (prazan period, pogrešan fajl, verzija),
// ST (pregled → Otkaži / Uvezi, potvrda zamene), error guessing (share sheet otkazan / nije dozvoljen, prevelik fajl).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { setupPage, expectNoConsoleErrors, repoIn, listEntries } from './helpers.js';

const FIXTURE = readFileSync(new URL('../fixtures/paycheck-anon.csv', import.meta.url));
const PRICES = { regular: 100000, overtime: 150000, weekend: 180000 };

test.afterEach(async ({ page }) => {
  expectNoConsoleErrors(page);
});

// share: 'none' (nema Web Share API -> preuzimanje), 'ok', 'abort', 'denied'
async function open(page, { share = 'none', entries = [], prices = PRICES } = {}) {
  await setupPage(page);
  await page.addInitScript((mode) => {
    const nav = globalThis.navigator;
    if (mode === 'none') {
      Object.defineProperty(nav, 'canShare', { value: undefined, configurable: true });
      Object.defineProperty(nav, 'share', { value: undefined, configurable: true });
      return;
    }
    globalThis.__shared = [];
    Object.defineProperty(nav, 'canShare', { value: (d) => Array.isArray(d?.files), configurable: true });
    Object.defineProperty(nav, 'share', {
      configurable: true,
      value: async ({ files }) => {
        if (mode === 'abort') throw new DOMException('otkazano', 'AbortError');
        if (mode === 'denied') throw new DOMException('nije dozvoljeno', 'NotAllowedError');
        for (const f of files) globalThis.__shared.push({ name: f.name, type: f.type, size: f.size, head: await f.slice(0, 64).text() });
      },
    });
  }, share);
  await page.goto('/#/podaci');
  await repoIn(page, async ([list, p]) => {
    const repo = await globalThis.__testRepo();
    if (p) await repo.setPrices(p);
    for (const e of list) await repo.saveEntry(e, { confirmInterruption: true });
  }, [entries, prices]);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Podaci' })).toBeVisible();
}

const work = (date, start = 480, end = 960) => ({ type: 'rad', date, start, end });
const downloadOf = async (page, click) => {
  const [dl] = await Promise.all([page.waitForEvent('download'), click()]);
  return { name: dl.suggestedFilename(), bytes: readFileSync(await dl.path()) };
};

test.describe('export (REQ-13)', () => {
  test('TC-13.1 CSV: preuzimanje, UTF-8 sa BOM-om, red za svaki dan tekućeg meseca + zbir', async ({ page }) => {
    await open(page, { entries: [work('2026-11-11'), { type: 'godisnji', from: '2026-11-02', to: '2026-11-03' }] });
    const f = await downloadOf(page, () => page.getByRole('button', { name: 'Izvezi CSV' }).click());
    expect(f.name).toBe('radno-vreme_2026-11-01_2026-11-30.csv');
    expect([...f.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = f.bytes.toString('utf8').slice(1).trimEnd().split('\r\n');
    expect(lines).toHaveLength(1 + 30 + 1);
    expect(lines[2]).toBe('02.11.2026;ponedeljak;radni;;0:00;0:00;godišnji;8.000,00;');
    expect(lines[11]).toBe('11.11.2026;sreda;praznik;08:00–16:00;8:00;0:00;;14.400,00;Dan primirja');
    expect(lines[31]).toBe('Ukupno novembar 2026;;;;8:00;0:00;godišnji: 2 d;30.400,00;zarada zaokružena na mesečnom nivou');
    await expect(page.getByRole('status')).toHaveText('Fajl je preuzet.');
  });

  test('TC-13.4 XLSX: preuzimanje ZIP paketa sa listom', async ({ page }) => {
    await open(page, { entries: [work('2026-11-11')] });
    const f = await downloadOf(page, () => page.getByRole('button', { name: 'Izvezi XLSX' }).click());
    expect(f.name).toBe('radno-vreme_2026-11-01_2026-11-30.xlsx');
    expect([...f.bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]); // „PK“: ZIP
    expect(f.bytes.includes(Buffer.from('xl/worksheets/sheet1.xml'))).toBe(true);
  });

  test('TC-13.2 / TC-13.6 prazan period -> poruka, fajl se ne pravi; od > do -> odbijeno', async ({ page }) => {
    await open(page, { entries: [work('2026-10-01')] });
    let downloads = 0;
    page.on('download', () => downloads++);
    await page.getByRole('button', { name: 'Izvezi CSV' }).click();
    await expect(page.locator('#export-error')).toHaveText('Nema unosa za izabrani period.');
    await page.getByLabel('Od', { exact: true }).fill('2026-10-02');
    await page.getByLabel('Do', { exact: true }).fill('2026-10-01');
    await page.getByRole('button', { name: 'Izvezi XLSX' }).click();
    await expect(page.locator('#export-error')).toHaveText('Datum „od“ je posle datuma „do“.');
    await page.getByLabel('Od', { exact: true }).fill('2026-10-01');
    const f = await downloadOf(page, () => page.getByRole('button', { name: 'Izvezi CSV' }).click());
    expect(f.name).toBe('radno-vreme_2026-10-01_2026-10-01.csv');
    await expect(page.locator('#export-error')).toBeHidden();
    expect(downloads).toBe(1);
  });

  test('AC-13.2 iOS share sheet: fajl ide kroz navigator.share sa imenom i tipom', async ({ page }) => {
    await open(page, { share: 'ok', entries: [work('2026-11-11')] });
    await page.getByRole('button', { name: 'Izvezi XLSX' }).click();
    await expect(page.getByRole('status')).toHaveText('Fajl je spreman.');
    expect(await page.evaluate(() => globalThis.__shared)).toMatchObject([{
      name: 'radno-vreme_2026-11-01_2026-11-30.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }]);
  });

  test('error guessing: share sheet zatvoren (AbortError) -> „otkazano“, bez preuzimanja', async ({ page }) => {
    await open(page, { share: 'abort', entries: [work('2026-11-11')] });
    let downloads = 0;
    page.on('download', () => downloads++);
    await page.getByRole('button', { name: 'Izvezi CSV' }).click();
    await expect(page.getByRole('status')).toHaveText('Snimanje fajla je otkazano.');
    expect(downloads).toBe(0);
  });

  test('error guessing: share nije dozvoljen (NotAllowedError) -> preuzimanje kao rezerva', async ({ page }) => {
    await open(page, { share: 'denied', entries: [work('2026-11-11')] });
    const f = await downloadOf(page, () => page.getByRole('button', { name: 'Izvezi CSV' }).click());
    expect(f.name).toMatch(/\.csv$/);
  });
});

test.describe('backup i restore (REQ-14)', () => {
  test('TC-14.1 UC kroz UI: backup -> brisanje podataka -> restore -> podaci identični', async ({ page }) => {
    await open(page, { entries: [work('2026-11-11'), { type: 'godisnji', from: '2026-12-01', to: '2026-12-04' }] });
    await repoIn(page, async () => (await globalThis.__testRepo()).setBalance(2026, '13', '2'));
    const original = await repoIn(page, async () => (await globalThis.__testRepo()).exportAll());
    const f = await downloadOf(page, () => page.getByRole('button', { name: 'Napravi backup' }).click());
    expect(f.name).toBe('radno-vreme-backup_2026-11-29.json'); // lokalni „danas“, ne UTC datum
    expect(JSON.parse(f.bytes.toString('utf8'))).toMatchObject({ format: 'moje-radno-vreme-backup', version: 1 });

    await repoIn(page, async () => (await globalThis.__testRepo()).replaceAll({ entries: [], prices: { regular: null, overtime: null, weekend: null }, balances: {} }));
    expect(await listEntries(page)).toEqual([]);

    await page.locator('#restore-file').setInputFiles({ name: f.name, mimeType: 'application/json', buffer: f.bytes });
    const dlg = page.getByRole('dialog', { name: 'Zameni sve podatke?' });
    await expect(dlg).toContainText('2 unosa (rad 1, godišnji 1, bolovanje 0), 11.11.2026 – 04.12.2026.');
    await dlg.getByRole('button', { name: 'Zameni' }).click();
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.getByRole('status')).toHaveText('Podaci su vraćeni iz backup-a (2 unosa).');
    await expect(page.locator('#dash-annual')).toHaveText('Godišnji: preostalo 7 (planirano 4)');
    const restored = await repoIn(page, async () => (await globalThis.__testRepo()).exportAll());
    const byId = (l) => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));
    expect({ ...restored, entries: byId(restored.entries) }).toEqual({ ...original, entries: byId(original.entries) });
  });

  for (const [id, name, content, msg] of [
    ['TC-14.2 EP nije JSON', 'x.json', 'Datum;Dan', 'Fajl nije backup (nije JSON).'],
    ['TC-14.2 EP prazan fajl', 'x.json', '', 'Fajl je prazan.'],
    ['TC-14.3 EP nepoznata verzija', 'x.json', JSON.stringify({ format: 'moje-radno-vreme-backup', version: 2, data: {} }), 'Nepoznata verzija backup-a (2).'],
    ['TC-14.4 EP preklapajući unosi', 'x.json', JSON.stringify({ format: 'moje-radno-vreme-backup', version: 1, data: {
      prices: { regular: null, overtime: null, weekend: null }, balances: [],
      entries: [{ id: 'a', type: 'rad', date: '2026-03-04', start: 480, end: 720 }, { id: 'b', type: 'rad', date: '2026-03-04', start: 600, end: 840 }],
    } }), '(unos br. 2)'],
  ]) {
    test(`${id} -> odbijeno porukom, postojeći podaci nepromenjeni (AC-14.4)`, async ({ page }) => {
      await open(page, { entries: [work('2026-11-11')] });
      const before = await listEntries(page);
      await page.locator('#restore-file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(content) });
      await expect(page.locator('#restore-result')).toContainText('Fajl nije učitan. Postojeći podaci nisu promenjeni.');
      await expect(page.locator('#restore-errors')).toContainText(msg);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(await listEntries(page)).toEqual(before);
    });
  }

  test('TC-14.5 ST validan fajl -> Otkaži: podaci nepromenjeni', async ({ page }) => {
    await open(page, { entries: [work('2026-11-11')] });
    const before = await listEntries(page);
    const backup = JSON.stringify({ format: 'moje-radno-vreme-backup', version: 1, createdAt: '2026-01-01T00:00:00.000Z', data: { prices: { regular: null, overtime: null, weekend: null }, balances: [], entries: [] } });
    await page.locator('#restore-file').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
    await expect(page.getByRole('dialog')).toContainText('Backup od 01.01.2026: 0 unosa');
    await page.getByRole('dialog').getByRole('button', { name: 'Otkaži' }).click();
    await expect(page.getByRole('status')).toHaveText('Ništa nije promenjeno.');
    expect(await listEntries(page)).toEqual(before);
  });

  test('error guessing: fajl veći od 10 MB se odbija pre čitanja', async ({ page }) => {
    await open(page);
    await page.locator('#restore-file').setInputFiles({ name: 'big.json', mimeType: 'application/json', buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 32) });
    await expect(page.locator('#restore-result')).toHaveText('Fajl je prevelik (najviše 10 MB).');
  });
});

test.describe('import CSV (REQ-16)', () => {
  test('TC-16.1 / AC-16.11 / TC-17.17 UC fixture: pregled -> Uvezi -> 164 unosa, dashboard 10 subota', async ({ page }) => {
    await open(page, { prices: null });
    await page.locator('#import-file').setInputFiles({ name: 'paycheck-anon.csv', mimeType: 'text/csv', buffer: FIXTURE });
    await expect(page.locator('#import-preview p')).toHaveText([
      '164 unosa rada, 02.02.2026 – 31.08.2026.', 'Sati: 1208:15, prekovremeno: 15:45.', 'Zarada: 1.160.500,00 RSD.', 'Upozorenja: 4.',
    ]);
    await expect(page.locator('#import-warnings li')).toHaveText([
      'Red 35: cena 0.13 je manja od 1,00 i uvezena je kao 0.', /Red 46:/, /Red 78:/, /Red 90:/,
    ]);
    const dlg = page.getByRole('dialog', { name: 'Uvezi podatke?' });
    await expect(dlg).toContainText('Postojeći podaci se ne menjaju.');
    await dlg.getByRole('button', { name: 'Uvezi' }).click();
    await expect(page).toHaveURL(/#\/mesec\/2026-08$/);
    await expect(page.getByRole('status')).toHaveText('Uvezeno: 164 unosa.');
    await expect(page.locator('#dash-saturdays')).toHaveText('Radne subote: 10');
    expect(await listEntries(page)).toHaveLength(164);
  });

  test('TC-16.23 ST pregled -> Otkaži: ništa nije uvezeno', async ({ page }) => {
    await open(page);
    await page.locator('#import-file').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: FIXTURE });
    await page.getByRole('dialog').getByRole('button', { name: 'Otkaži' }).click();
    await expect(page.getByRole('status')).toHaveText('Ništa nije uvezeno.');
    await expect(page.locator('#import-preview')).toHaveCount(0);
    expect(await listEntries(page)).toEqual([]);
  });

  test('TC-16.21 ST 163 ispravna + 1 neispravan red -> ništa nije uvezeno, red i razlog u izveštaju', async ({ page }) => {
    await open(page);
    const lines = FIXTURE.toString('utf8').split('\n');
    lines[100] = lines[100].replace(',1000,', ',abc,');
    await page.locator('#import-file').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) });
    await expect(page.locator('#import-result')).toContainText('Ništa nije uvezeno: 1 greška.');
    await expect(page.locator('#import-errors li')).toHaveText(['Red 101: Neispravna cena u koloni „Normal hours Hourly cost -  RSD“.']);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await listEntries(page)).toEqual([]);
  });

  test('TC-16.22 ST ponovni import istog fajla -> odbijeno; lista skraćena na 20 + „i još 144“', async ({ page }) => {
    await open(page);
    await repoIn(page, async (text) => {
      const { parsePaycheck } = await import(`${globalThis.location.origin}/core/importCsv.js`);
      await (await globalThis.__testRepo()).importEntries(parsePaycheck(text).drafts);
    }, FIXTURE.toString('utf8'));
    await page.locator('#import-file').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: FIXTURE });
    await expect(page.locator('#import-result')).toContainText('Ništa nije uvezeno: 164 greške.');
    await expect(page.locator('#import-errors li').first()).toHaveText('Red 2: Preklapa se sa postojećim unosom rada.');
    await expect(page.locator('#import-errors li')).toHaveCount(21);
    await expect(page.locator('#import-errors li').last()).toHaveText('… i još 144.');
    expect(await listEntries(page)).toHaveLength(164);
  });

  test('TC-16.2 EP pogrešno zaglavlje -> odbijeno', async ({ page }) => {
    await open(page);
    const bad = FIXTURE.toString('utf8').replace('cost -  RSD', 'cost - RSD');
    await page.locator('#import-file').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(bad) });
    await expect(page.locator('#import-errors li')).toHaveText(['Red 1: Zaglavlje ne odgovara formatu stare aplikacije (Paycheck).']);
  });

  test('TC-16.18 DT dva reda koja se preklapaju -> oba broja reda u poruci', async ({ page }) => {
    await open(page);
    const csv = `${FIXTURE.toString('utf8').split('\n')[0]}\n04/03/2026 07:00,04/03/2026 15:00,-,1000,-,""\n04/03/2026 14:00,04/03/2026 18:00,-,1000,-,""`;
    await page.locator('#import-file').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await expect(page.locator('#import-errors li')).toHaveText(['Red 3: Preklapa se sa redom 2.']);
  });

  test('TC-15.3 ekran Podaci sa greškama na 375 px: bez horizontalnog skrolovanja; meni „Podaci“ aktivan', async ({ page }) => {
    await open(page);
    await page.locator('#import-file').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from('x') });
    await expect(page.locator('#import-errors')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Podaci' })).toHaveAttribute('aria-current', 'page');
    const [sw, cw] = await page.evaluate(() => [globalThis.document.documentElement.scrollWidth, globalThis.document.documentElement.clientWidth]);
    expect(sw).toBeLessThanOrEqual(cw);
  });
});

test('BVA backup u 00:30 po beogradskom vremenu: ime fajla nosi lokalni datum, createdAt je UTC', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-29T23:30:00Z') }); // 30.11.2026 00:30 u Beogradu
  await setupPage(page, '2026-11-30');
  await page.addInitScript(() => {
    Object.defineProperty(globalThis.navigator, 'canShare', { value: undefined, configurable: true });
  });
  await page.goto('/#/podaci');
  const f = await downloadOf(page, () => page.getByRole('button', { name: 'Napravi backup' }).click());
  expect(f.name).toBe('radno-vreme-backup_2026-11-30.json');
  expect(JSON.parse(f.bytes.toString('utf8')).createdAt).toMatch(/^2026-11-29T23:30:0\d\.\d{3}Z$/); // sat u testu teče
});
