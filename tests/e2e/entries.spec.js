// T-13: unos, izmena i brisanje rada i odsustva (REQ-02 – REQ-06, REQ-10, REQ-11, D-46). WebKit, 375×667.
// Tehnike: EP i BVA (vreme, datumi, opsezi), DT (rad × odsustvo, godišnji × bolovanje), ST (potvrda prekida,
// izmena, brisanje sa Otkaži / Obriši). Postojeće stanje se priprema kroz repozitorijum, pa se stranica učitava ponovo.
import { test, expect } from '@playwright/test';
import { setupPage, expectNoConsoleErrors, repoIn, listEntries } from './helpers.js';

test.beforeEach(async ({ page }) => {
  await setupPage(page);
});
test.afterEach(async ({ page }) => {
  expectNoConsoleErrors(page);
});

const PRICES = { regular: 100000, overtime: 150000, weekend: 180000 };
const seed = (page, entries, { prices = PRICES, balance = null } = {}) => repoIn(page, async ([list, p, b]) => {
  const repo = await globalThis.__testRepo();
  if (p) await repo.setPrices(p);
  if (b) await repo.setBalance(b.year, String(b.total), String(b.usedBefore));
  const ids = [];
  for (const e of list) ids.push((await repo.saveEntry(e.draft, { confirmInterruption: true })).entry.id);
  return ids;
}, [entries.map((draft) => ({ draft })), prices, balance]);

const openNew = async (page) => {
  await page.goto('/#/unos');
  await expect(page.getByRole('heading', { name: 'Novi unos' })).toBeVisible();
};
const pickType = (page, label) => page.locator('.segmented label', { hasText: label }).click();
const fillWork = async (page, date, start, end) => {
  await page.getByLabel('Datum').fill(date);
  await page.getByLabel('Početak').fill(start);
  await page.getByLabel('Kraj').fill(end);
};
const fillLeave = async (page, from, to) => {
  await page.getByLabel('Od', { exact: true }).fill(from);
  await page.getByLabel('Do', { exact: true }).fill(to);
};
const save = (page) => page.getByRole('button', { name: 'Sačuvaj' }).click();
const status = (page) => page.getByRole('status');
const formError = (page) => page.locator('#form-error');
const work = (date, start, end) => ({ type: 'rad', date, start, end });
const annual = (from, to) => ({ type: 'godisnji', from, to });
const sick = (from, to) => ({ type: 'bolovanje', from, to });
const leaves = async (page) => (await listEntries(page)).filter((e) => e.type !== 'rad').map((e) => [e.type, e.from, e.to]).sort();

test.describe('unos rada (REQ-02, REQ-03)', () => {
  test('TC-02.1 / TC-02.3 UC 08:00–18:00 -> snimljeno, odmah 10:00 h, prekovremeno 2:00, zarada 11.000,00 (AC-02.4)', async ({ page }) => {
    await openNew(page);
    await seed(page, []);
    await fillWork(page, '2026-03-04', '08:00', '18:00');
    await save(page);
    await expect(status(page)).toHaveText('Snimljeno. sreda 04.03.2026: 10:00 h, prekovremeno 2:00, zarada 11.000,00 RSD');
    expect(await listEntries(page)).toMatchObject([{ type: 'rad', date: '2026-03-04', start: 480, end: 1080, prices: PRICES }]);
  });

  test('forma ostaje za sledeći unos istog dana: datum zadržan, vremena obrisana', async ({ page }) => {
    await openNew(page);
    await fillWork(page, '2026-03-04', '08:00', '12:00');
    await save(page);
    await expect(page.getByLabel('Datum')).toHaveValue('2026-03-04');
    await expect(page.getByLabel('Početak')).toHaveValue('');
    await expect(page.getByLabel('Početak')).toBeFocused();
    await page.getByLabel('Početak').fill('12:00');
    await page.getByLabel('Kraj').fill('16:00');
    await save(page);
    await expect(status(page)).toContainText('8:00 h, prekovremeno 0:00, zarada —');
  });

  test('EP „0800“ i „1630“ (numerička tastatura) -> 08:00–16:30', async ({ page }) => {
    await openNew(page);
    await fillWork(page, '2026-03-04', '0800', '1630');
    await save(page);
    expect(await listEntries(page)).toMatchObject([{ start: 480, end: 990 }]);
  });

  test('TC-02.2 EP prazan datum / početak / kraj -> odbijeno, polja označena', async ({ page }) => {
    await openNew(page);
    await page.getByLabel('Datum').fill('');
    await save(page);
    for (const [id, msg] of [['work-date', 'Upiši datum.'], ['work-start', 'Upiši početak.'], ['work-end', 'Upiši kraj.']]) {
      await expect(page.locator(`#${id}-error`)).toHaveText(msg);
      await expect(page.locator(`#${id}`)).toHaveAttribute('aria-invalid', 'true');
    }
    await expect(page.getByLabel('Datum')).toBeFocused();
    expect(await listEntries(page)).toEqual([]);
  });

  for (const [id, date, ok] of [
    ['TC-02.5 BVA', '1999-12-31', false], ['TC-02.5 BVA', '2000-01-01', true],
    ['TC-02.5 BVA', '2099-12-31', true], ['TC-02.5 BVA', '2100-01-01', false], ['TC-02.6 EP budućnost', '2027-01-04', true],
  ]) {
    test(`${id} datum ${date} -> ${ok ? 'prihvaćeno' : 'odbijeno'}`, async ({ page }) => {
      await openNew(page);
      await fillWork(page, date, '08:00', '09:00');
      await save(page);
      if (ok) await expect(status(page)).toContainText('Snimljeno.');
      else await expect(page.locator('#work-date-error')).toHaveText('Datum mora biti od 01.01.2000 do 31.12.2099.');
      expect(await listEntries(page)).toHaveLength(ok ? 1 : 0);
    });
  }

  for (const [id, start, end, field, msg] of [
    ['TC-03.1 BVA', '08:00', '08:00', 'end', 'Kraj mora biti posle početka'],
    ['TC-03.3 BVA', '08:00', '07:59', 'end', 'Kraj mora biti posle početka'],
    ['TC-03.6 BVA', '24:00', '24:00', 'start', 'najkasnije 23:59'],
    ['TC-03.7 BVA', '08:00', '24:01', 'end', 'od 00:00 do 24:00'],
    ['TC-03.7 BVA', '08:00', '25:00', 'end', 'od 00:00 do 24:00'],
    ['TC-03.8 EP', '22:00', '02:00', 'end', 'preko ponoći'],
    ['TC-03.9 EP', '8:5', '16:00', 'start', 'SS:MM'],
    ['TC-03.9 EP', 'ab:cd', '16:00', 'start', 'SS:MM'],
    ['TC-03.9 EP', '08:00:30', '16:00', 'start', 'SS:MM'],
  ]) {
    test(`${id} ${start}–${end} -> odbijeno`, async ({ page }) => {
      await openNew(page);
      await fillWork(page, '2026-03-04', start, end);
      await save(page);
      await expect(page.locator(`#work-${field}-error`)).toContainText(msg);
      expect(await listEntries(page)).toEqual([]);
    });
  }

  test('TC-03.2 / 03.4 / 03.5 BVA 08:00–08:01, 00:00–24:00 (prekovremeno 16h), 23:59–24:00 -> prihvaćeno', async ({ page }) => {
    await openNew(page);
    await fillWork(page, '2026-03-04', '00:00', '24:00');
    await save(page);
    await expect(status(page)).toContainText('24:00 h, prekovremeno 16:00');
    await fillWork(page, '2026-03-05', '08:00', '08:01');
    await save(page);
    await expect(status(page)).toContainText('0:01 h');
    await fillWork(page, '2026-03-06', '23:59', '24:00');
    await save(page);
    expect(await listEntries(page)).toHaveLength(3);
  });

  for (const [id, start, end, ok] of [
    ['TC-04.1 BVA dodir', '12:00', '16:00', true], ['TC-04.2 BVA 1 min', '11:59', '16:00', false],
    ['TC-04.3 BVA dodir levo', '04:00', '08:00', true], ['TC-04.4 BVA', '04:00', '08:01', false],
    ['TC-04.5 EP unutar', '09:00', '10:00', false], ['TC-04.6 EP obuhvata', '07:00', '13:00', false], ['TC-04.7 EP isti', '08:00', '12:00', false],
  ]) {
    test(`${id}: postojeći 08:00–12:00, novi ${start}–${end} -> ${ok ? 'prihvaćeno' : 'odbijeno, navedeno vreme'}`, async ({ page }) => {
      await openNew(page);
      await seed(page, [work('2026-03-04', 480, 720)]);
      await fillWork(page, '2026-03-04', start, end);
      await save(page);
      if (ok) await expect(status(page)).toContainText('Snimljeno.');
      else await expect(formError(page)).toHaveText('Preklapa se sa unosom 08:00–12:00 istog dana.');
      expect(await listEntries(page)).toHaveLength(ok ? 2 : 1);
    });
  }
});

test.describe('unos odsustva (REQ-05, REQ-06)', () => {
  test('TC-05.3 / AC-05.6 EP broj dana uživo: pet 06.03. – pon 09.03. -> 2', async ({ page }) => {
    await openNew(page);
    await pickType(page, 'Godišnji');
    await fillLeave(page, '2026-03-06', '2026-03-09');
    await expect(page.locator('#leave-days')).toHaveText('Dana odsustva: 2 (subota, nedelja i praznici se ne broje).');
    await save(page);
    await expect(status(page)).toHaveText('Snimljeno: Godišnji 06.03.2026 – 09.03.2026 (2 dana).');
  });

  test('TC-05.6 EP 09.–13.11.2026 sa praznikom 11.11. -> 4 dana', async ({ page }) => {
    await openNew(page);
    await pickType(page, 'Bolovanje');
    await fillLeave(page, '2026-11-09', '2026-11-13');
    await expect(page.locator('#leave-days')).toContainText('Dana odsustva: 4');
  });

  test('TC-05.4 / 05.5 BVA samo vikend -> odbijeno (0 dana)', async ({ page }) => {
    await openNew(page);
    await pickType(page, 'Godišnji');
    await fillLeave(page, '2026-03-07', '2026-03-08');
    await expect(page.locator('#leave-days')).toHaveText('U opsegu nema nijednog radnog dana.');
    await save(page);
    await expect(formError(page)).toContainText('nema nijednog radnog dana');
    expect(await listEntries(page)).toEqual([]);
  });

  test('TC-05.2 BVA od > do za 1 dan -> odbijeno', async ({ page }) => {
    await openNew(page);
    await pickType(page, 'Bolovanje');
    await fillLeave(page, '2026-03-10', '2026-03-09');
    await save(page);
    await expect(page.locator('#leave-to-error')).toHaveText('Datum „do“ ne može biti pre datuma „od“.');
  });

  for (const [id, existing, draftType, from, to, msg] of [
    ['TC-06.1 DT', [annual('2026-03-02', '2026-03-06')], 'rad', '2026-03-04', null, 'Datum 04.03.2026 je u opsegu godišnjeg 02.03.2026 – 06.03.2026'],
    ['TC-06.2 BVA vikend u opsegu', [annual('2026-03-02', '2026-03-08')], 'rad', '2026-03-07', null, 'u opsegu godišnjeg'],
    ['TC-06.5 DT bolovanje', [sick('2026-03-02', '2026-03-08')], 'rad', '2026-03-07', null, 'u opsegu bolovanja'],
    ['TC-06.6 DT', [work('2026-03-04', 480, 960)], 'Bolovanje', '2026-03-02', '2026-03-06', 'Opseg sadrži rad 04.03.2026 (08:00–16:00).'],
    ['TC-06.7 DT', [annual('2026-03-02', '2026-03-06')], 'Godišnji', '2026-03-06', '2026-03-10', 'Opseg se preklapa sa godišnjeg 02.03.2026 – 06.03.2026, od 06.03.2026.'],
    ['TC-06.10 DT D-29', [sick('2026-03-04', '2026-03-06')], 'Godišnji', '2026-03-02', '2026-03-13', 'Godišnji ne može obuhvatiti bolovanje 04.03.2026 – 06.03.2026 (od 04.03.2026).'],
  ]) {
    test(`${id} -> odbijeno, prvi konfliktni datum u poruci (AC-06.7)`, async ({ page }) => {
      await openNew(page);
      await seed(page, existing);
      const before = await listEntries(page);
      if (draftType === 'rad') await fillWork(page, from, '08:00', '09:00');
      else {
        await pickType(page, draftType);
        await fillLeave(page, from, to);
      }
      await save(page);
      await expect(formError(page)).toContainText(msg);
      expect(await listEntries(page)).toEqual(before);
    });
  }

  test('TC-06.8 BVA godišnji koji dodiruje postojeći -> prihvaćeno', async ({ page }) => {
    await openNew(page);
    await seed(page, [annual('2026-03-02', '2026-03-06')]);
    await pickType(page, 'Godišnji');
    await fillLeave(page, '2026-03-07', '2026-03-13');
    await save(page);
    await expect(status(page)).toContainText('Snimljeno: Godišnji 07.03.2026 – 13.03.2026 (5 dana).');
  });

  test('TC-06.11 ST bolovanje preko godišnjeg -> potvrda sa starim i novim opsegom -> godišnji 02.–03.03.', async ({ page }) => {
    await openNew(page);
    await seed(page, [annual('2026-03-02', '2026-03-13')]);
    await pickType(page, 'Bolovanje');
    await fillLeave(page, '2026-03-04', '2026-03-06');
    await save(page);
    const dlg = page.getByRole('dialog', { name: 'Bolovanje prekida godišnji' });
    await expect(dlg).toContainText('Godišnji 02.03.2026 – 13.03.2026 se skraćuje na 02.03.2026 – 03.03.2026 (2 dana).');
    await dlg.getByRole('button', { name: 'Snimi bolovanje' }).click();
    await expect(status(page)).toContainText('Snimljeno: Bolovanje 04.03.2026 – 06.03.2026 (3 dana).');
    expect(await leaves(page)).toEqual([['bolovanje', '2026-03-04', '2026-03-06'], ['godisnji', '2026-03-02', '2026-03-03']]);
  });

  test('TC-06.12 BVA bolovanje od istog dana -> potvrda „se briše“ -> godišnji obrisan', async ({ page }) => {
    await openNew(page);
    await seed(page, [annual('2026-03-02', '2026-03-13')]);
    await pickType(page, 'Bolovanje');
    await fillLeave(page, '2026-03-02', '2026-03-04');
    await save(page);
    await expect(page.getByRole('dialog')).toContainText('Godišnji 02.03.2026 – 13.03.2026 se briše.');
    await page.getByRole('button', { name: 'Snimi bolovanje' }).click();
    await expect(status(page)).toContainText('Snimljeno');
    expect(await leaves(page)).toEqual([['bolovanje', '2026-03-02', '2026-03-04']]);
  });

  test('TC-06.20 ST potvrda -> Otkaži: ništa nije promenjeno, bolovanje nije snimljeno', async ({ page }) => {
    await openNew(page);
    await seed(page, [annual('2026-03-02', '2026-03-13')]);
    await pickType(page, 'Bolovanje');
    await fillLeave(page, '2026-03-04', '2026-03-06');
    await save(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Otkaži' }).click();
    await expect(status(page)).toHaveText('Ništa nije promenjeno.');
    expect(await leaves(page)).toEqual([['godisnji', '2026-03-02', '2026-03-13']]);
  });

  test('TC-06.19 DT bolovanje preko godišnjeg i rada -> odbijeno bez potvrde, godišnji nepromenjen', async ({ page }) => {
    await openNew(page);
    await seed(page, [annual('2026-03-02', '2026-03-13'), work('2026-03-16', 480, 960)]);
    await pickType(page, 'Bolovanje');
    await fillLeave(page, '2026-03-12', '2026-03-16');
    await save(page);
    await expect(formError(page)).toContainText('Opseg sadrži rad 16.03.2026');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await leaves(page)).toEqual([['godisnji', '2026-03-02', '2026-03-13']]);
  });

  test('TC-17.4 BVA preostalo 3, novi godišnji od 4 dana -> odbijeno, „Preostalo: 3 dana“ (D-46)', async ({ page }) => {
    await openNew(page);
    await seed(page, [], { balance: { year: 2026, total: 3, usedBefore: 0 } });
    await pickType(page, 'Godišnji');
    await fillLeave(page, '2026-03-02', '2026-03-05');
    await save(page);
    await expect(formError(page)).toHaveText('Nema dovoljno dana godišnjeg za 2026. Preostalo: 3 dana.');
    await fillLeave(page, '2026-03-02', '2026-03-04');
    await save(page);
    await expect(status(page)).toContainText('Snimljeno');
  });
});

test.describe('izmena (REQ-10) i brisanje (REQ-11)', () => {
  const openEdit = async (page, id) => {
    await page.goto(`/#/izmena/${id}`);
    await expect(page.getByRole('heading', { name: 'Izmena unosa' })).toBeVisible();
  };

  test('TC-10.1 / TC-04.9 ST izmena 08–12 u 08–13 -> snimljeno, nazad na mesec, poruka', async ({ page }) => {
    await page.goto('/');
    const [id] = await seed(page, [work('2026-03-04', 480, 720)]);
    await openEdit(page, id);
    await expect(page.locator('#entry-type')).toHaveText('Vrsta: Rad');
    await expect(page.locator('.segmented')).toHaveCount(0); // AC-10.4: vrsta se ne bira
    await page.getByLabel('Kraj').fill('13:00');
    await save(page);
    await expect(page).toHaveURL(/#\/mesec\/2026-03$/);
    await expect(status(page)).toContainText('Snimljeno. sreda 04.03.2026: 5:00 h');
    await expect(page.locator('#entry-list li')).toHaveCount(1);
    await expect(page.locator('#entry-list')).toContainText('Rad 08:00–13:00');
  });

  test('TC-10.2 ST izmena posle promene cena -> zarada po starim cenama unosa', async ({ page }) => {
    await page.goto('/');
    const [id] = await seed(page, [work('2026-03-04', 480, 960)]);
    await repoIn(page, async () => (await globalThis.__testRepo()).setPrices({ regular: 1, overtime: 1, weekend: 1 }));
    await openEdit(page, id);
    await page.getByLabel('Početak').fill('09:00');
    await page.getByLabel('Kraj').fill('17:00');
    await save(page);
    await expect(status(page)).toContainText('zarada 8.000,00 RSD');
  });

  test('TC-10.4 / TC-04.10 ST nevalidna izmena (preklapanje) -> odbijeno, unos nepromenjen', async ({ page }) => {
    await page.goto('/');
    const [a] = await seed(page, [work('2026-03-04', 480, 720), work('2026-03-04', 780, 900)]);
    await openEdit(page, a);
    await page.getByLabel('Kraj').fill('14:00');
    await save(page);
    await expect(formError(page)).toHaveText('Preklapa se sa unosom 13:00–15:00 istog dana.');
    await page.getByRole('link', { name: 'Otkaži' }).click();
    await expect(page).toHaveURL(/#\/mesec\/2026-03$/);
    expect((await listEntries(page)).find((e) => e.id === a)).toMatchObject({ start: 480, end: 720 });
  });

  test('TC-06.21 ST izmena bolovanja 16.–17. na 11.–17.03. -> potvrda -> godišnji 02.–10.03.', async ({ page }) => {
    await page.goto('/');
    const [, s] = await seed(page, [annual('2026-03-02', '2026-03-13'), sick('2026-03-16', '2026-03-17')]);
    await openEdit(page, s);
    await expect(page.locator('#entry-type')).toHaveText('Vrsta: Bolovanje');
    await page.getByLabel('Od', { exact: true }).fill('2026-03-11');
    await save(page);
    await expect(page.getByRole('dialog')).toContainText('se skraćuje na 02.03.2026 – 10.03.2026 (7 dana).');
    await page.getByRole('button', { name: 'Snimi bolovanje' }).click();
    await expect(page).toHaveURL(/#\/mesec\/2026-03$/);
    expect(await leaves(page)).toEqual([['bolovanje', '2026-03-11', '2026-03-17'], ['godisnji', '2026-03-02', '2026-03-10']]);
  });

  test('TC-06.22 ST izmena opsega odsustva tako da obuhvati rad -> odbijeno, stari opseg nepromenjen', async ({ page }) => {
    await page.goto('/');
    const [g] = await seed(page, [annual('2026-03-02', '2026-03-06'), work('2026-03-09', 480, 960)]);
    await openEdit(page, g);
    await page.getByLabel('Do', { exact: true }).fill('2026-03-10');
    await save(page);
    await expect(formError(page)).toContainText('Opseg sadrži rad 09.03.2026');
    expect(await leaves(page)).toEqual([['godisnji', '2026-03-02', '2026-03-06']]);
  });

  test('EP izmena nepostojećeg unosa -> poruka', async ({ page }) => {
    await page.goto('/#/izmena/nepostoji');
    await expect(page.getByText('Unos ne postoji.')).toBeVisible();
  });

  test('TC-11.1 ST Obriši -> Otkaži: unos postoji', async ({ page }) => {
    await page.goto('/');
    const [id] = await seed(page, [work('2026-03-04', 480, 960)]);
    await openEdit(page, id);
    await page.getByRole('button', { name: 'Obriši' }).click();
    const dlg = page.getByRole('dialog', { name: 'Obriši unos?' });
    await expect(dlg).toContainText('Rad, sreda 04.03.2026, 08:00–16:00'); // AC-11.1
    await dlg.getByRole('button', { name: 'Otkaži' }).click();
    await expect(dlg).toBeHidden();
    expect(await listEntries(page)).toHaveLength(1);
  });

  test('TC-11.2 / TC-11.3 ST Obriši -> Obriši: unos ne postoji, poruka, preostali unos istog dana ostaje', async ({ page }) => {
    await page.goto('/');
    const [, b] = await seed(page, [work('2026-03-04', 480, 720), work('2026-03-04', 780, 1140)]);
    await openEdit(page, b);
    await page.getByRole('button', { name: 'Obriši' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Obriši' }).click();
    await expect(page).toHaveURL(/#\/mesec\/2026-03$/);
    await expect(status(page)).toHaveText('Unos je obrisan.');
    expect(await listEntries(page)).toMatchObject([{ start: 480, end: 720 }]);
  });

  test('TC-11.4 ST brisanje odsustva pon–pet -> svih 5 dana slobodno za rad', async ({ page }) => {
    await page.goto('/');
    const [id] = await seed(page, [sick('2026-03-02', '2026-03-06')]);
    await openEdit(page, id);
    await page.getByRole('button', { name: 'Obriši' }).click();
    await expect(page.getByRole('dialog')).toContainText('Bolovanje 02.03.2026 – 06.03.2026 (5 dana)');
    await page.getByRole('dialog').getByRole('button', { name: 'Obriši' }).click();
    await page.goto('/#/unos');
    for (const d of ['02', '03', '04', '05', '06']) {
      await fillWork(page, `2026-03-${d}`, '08:00', '09:00');
      await save(page);
      await expect(status(page)).toContainText(`${d}.03.2026`);
    }
    expect(await listEntries(page)).toHaveLength(5);
  });

  test('TC-11.5 ST prekid (TC-06.11), pa brisanje bolovanja -> godišnji ostaje 02.–03.03. (P-09)', async ({ page }) => {
    await page.goto('/');
    const [, s] = await seed(page, [annual('2026-03-02', '2026-03-13'), sick('2026-03-04', '2026-03-06')]);
    await openEdit(page, s);
    await page.getByRole('button', { name: 'Obriši' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Obriši' }).click();
    await expect(status(page)).toHaveText('Unos je obrisan.');
    expect(await leaves(page)).toEqual([['godisnji', '2026-03-02', '2026-03-03']]);
  });
});

test.describe('početna: lista po mesecu', () => {
  test('mesec, navigacija napred/nazad, prazan mesec, link za izmenu', async ({ page }) => {
    await page.goto('/');
    await seed(page, [work('2026-11-27', 480, 960), annual('2026-10-26', '2026-11-03'), work('2026-11-28', 480, 600)]);
    await page.reload();
    await expect(page.locator('#month-label')).toHaveText('novembar 2026');
    await expect(page.locator('#entry-list li')).toHaveText([
      /subota 28\.11\.2026.*Rad 08:00–10:00/, /petak 27\.11\.2026.*Rad 08:00–16:00/, /26\.10\.2026 – 03\.11\.2026.*Godišnji, 7 d/,
    ]);
    await page.getByRole('link', { name: 'Prethodni mesec' }).click();
    await expect(page.locator('#month-label')).toHaveText('oktobar 2026');
    await expect(page.locator('#entry-list li')).toHaveCount(1);
    await page.getByRole('link', { name: 'Sledeći mesec' }).click();
    await page.getByRole('link', { name: 'Sledeći mesec' }).click();
    await expect(page.locator('#month-label')).toHaveText('decembar 2026');
    await expect(page.locator('#entry-list-empty')).toHaveText('Nema unosa u ovom mesecu.');
    await page.getByRole('link', { name: 'Prethodni mesec' }).click();
    await page.getByRole('link', { name: /Izmeni: Rad 08:00–10:00/ }).click();
    await expect(page.getByRole('heading', { name: 'Izmena unosa' })).toBeVisible();
    await expect(page.getByLabel('Kraj')).toHaveValue('10:00');
  });

  test('BVA granice: januar 2000 nema „prethodni“, decembar 2099 nema „sledeći“', async ({ page }) => {
    await page.goto('/#/mesec/2000-01');
    await expect(page.locator('#month-label')).toHaveText('januar 2000');
    await expect(page.getByRole('link', { name: 'Prethodni mesec' })).toHaveCount(0);
    await page.goto('/#/mesec/2099-12');
    await expect(page.getByRole('link', { name: 'Sledeći mesec' })).toHaveCount(0);
  });

  test('TC-15.3 forma sa greškama i lista na 375 px: bez horizontalnog skrolovanja', async ({ page }) => {
    await openNew(page);
    await page.getByLabel('Datum').fill('');
    await save(page);
    await expect(page.locator('#work-date-error')).toBeVisible();
    for (const t of ['Godišnji', 'Rad']) {
      await pickType(page, t);
      const [sw, cw] = await page.evaluate(() => [globalThis.document.documentElement.scrollWidth, globalThis.document.documentElement.clientWidth]);
      expect(sw).toBeLessThanOrEqual(cw);
    }
  });
});

test('polja za datum nemaju inputmode (iOS prikazuje izbor datuma, ne numeričku tastaturu)', async ({ page }) => {
  await openNew(page);
  for (const id of ['work-date', 'leave-from', 'leave-to']) await expect(page.locator(`#${id}`)).not.toHaveAttribute('inputmode', /.*/);
  await expect(page.locator('#work-start')).toHaveAttribute('inputmode', 'numeric');
});

// Podrazumevana smena (D-56, AC-02.5 – AC-02.8)
test.describe('podrazumevana smena 07:00–15:00 (REQ-02)', () => {
  const dateField = (page) => page.getByLabel('Datum');
  const expectTimes = async (page, start, end) => {
    await expect(page.getByLabel('Početak')).toHaveValue(start);
    await expect(page.getByLabel('Kraj')).toHaveValue(end);
  };
  // Posle promene datuma polja su prazna dok forma čita bazu. Naše čitanje se završava posle njenog,
  // pa provera „prazno“ posle toga ne može lažno da prođe.
  const pickDate = async (page, date) => {
    await dateField(page).fill(date);
    await listEntries(page);
  };
  const openDay = async (page, date) => {
    await page.goto(`/#/unos/${date}`);
    await expect(dateField(page)).toHaveValue(date);
  };

  test('TC-02.8 UC dan bez unosa -> 07:00 / 15:00, odmah „Sačuvaj“ -> 8:00 h, prekovremeno 0:00', async ({ page }) => {
    await openNew(page);
    await openDay(page, '2026-03-04');
    await expectTimes(page, '07:00', '15:00');
    await save(page);
    await expect(status(page)).toContainText('8:00 h, prekovremeno 0:00');
    expect(await listEntries(page)).toMatchObject([{ type: 'rad', date: '2026-03-04', start: 420, end: 900 }]);
    await expectTimes(page, '', ''); // dan sada ima rad (AC-02.6)
    await pickDate(page, '2026-03-05');
    await expectTimes(page, '07:00', '15:00'); // posle snimanja se popunjavanje ponovo primenjuje
  });

  test('TC-02.9 DT dan sa radom -> polja prazna (otvaranje po linku i izbor datuma)', async ({ page }) => {
    await openNew(page);
    await seed(page, [work('2026-03-04', 420, 900)]);
    await openDay(page, '2026-03-04');
    await expectTimes(page, '', '');
    await openDay(page, '2026-03-05');
    await expectTimes(page, '07:00', '15:00');
    await pickDate(page, '2026-03-04');
    await expectTimes(page, '', '');
  });

  test('TC-02.9 DT današnji datum (bez linka) sa radom -> prazno', async ({ page }) => {
    await openNew(page);
    await seed(page, [work('2026-11-29', 420, 900)]);
    await page.reload();
    await expect(dateField(page)).toHaveValue('2026-11-29');
    await expectTimes(page, '', '');
  });

  test('AC-02.5 DT dan sa odsustvom, bez rada -> popunjeno', async ({ page }) => {
    await openNew(page);
    await seed(page, [annual('2026-03-02', '2026-03-06')]);
    await openDay(page, '2026-03-04');
    await expectTimes(page, '07:00', '15:00');
  });

  for (const [kind, date] of [['subota', '2026-12-05'], ['nedelja', '2026-12-06'], ['praznik (sreda)', '2026-11-11']]) {
    test(`TC-02.10 DT prazan neradni dan: ${kind} ${date} -> popunjeno`, async ({ page }) => {
      await openNew(page);
      await openDay(page, date);
      await expectTimes(page, '07:00', '15:00');
    });
  }

  test('TC-02.11 ST netaknuta polja: prazan dan -> dan sa radom -> prazan dan', async ({ page }) => {
    await openNew(page);
    await seed(page, [work('2026-03-05', 420, 900)]);
    await pickDate(page, '2026-03-04');
    await expectTimes(page, '07:00', '15:00');
    await pickDate(page, '2026-03-05');
    await expectTimes(page, '', '');
    await pickDate(page, '2026-03-06');
    await expectTimes(page, '07:00', '15:00');
  });

  for (const [what, label, value, start, end] of [
    ['prepisan početak', 'Početak', '09:00', '09:00', '15:00'],
    ['prepisan kraj', 'Kraj', '17:00', '07:00', '17:00'],
    ['obrisan početak', 'Početak', '', '', '15:00'],
  ]) {
    test(`TC-02.12 ST ${what}, pa promena datuma -> oba polja nepromenjena`, async ({ page }) => {
      await openNew(page);
      await seed(page, [work('2026-03-05', 420, 900)]);
      await pickDate(page, '2026-03-04');
      await expectTimes(page, '07:00', '15:00');
      await page.getByLabel(label).fill(value);
      for (const date of ['2026-03-05', '2026-03-06']) {
        await pickDate(page, date);
        await expectTimes(page, start, end);
      }
    });
  }

  test('TC-02.13 EP izmena unosa 09:00–12:00 -> njegova vremena, promena datuma ih ne menja', async ({ page }) => {
    await openNew(page);
    const [id] = await seed(page, [work('2026-03-04', 540, 720)]);
    await page.goto(`/#/izmena/${id}`);
    await expect(page.getByRole('heading', { name: 'Izmena unosa' })).toBeVisible();
    await expectTimes(page, '09:00', '12:00');
    await pickDate(page, '2026-03-05');
    await expectTimes(page, '09:00', '12:00');
  });

  test('TC-02.14 EG Rad -> Godišnji -> Rad: netaknuta i prepisana vremena ostaju', async ({ page }) => {
    await openNew(page);
    await openDay(page, '2026-03-04');
    const roundTrip = async () => {
      await pickType(page, 'Godišnji');
      await expect(page.getByLabel('Početak')).toBeHidden();
      await pickType(page, 'Rad');
    };
    await expectTimes(page, '07:00', '15:00');
    await roundTrip();
    await expectTimes(page, '07:00', '15:00');
    await page.getByLabel('Početak').fill('10:00');
    await roundTrip();
    await expectTimes(page, '10:00', '15:00');
  });
});
