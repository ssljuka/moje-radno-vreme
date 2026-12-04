// T-14: dashboard (REQ-17) i pregledi dan / nedelja / mesec (REQ-12). WebKit, 375×667, danas = 29.11.2026.
// Tehnike: UC (primer iz zahteva, TC-17.21 raspored), BVA (granica meseca u nedelji, danas = subota / dan pre,
// 1.1. nove godine, granica opsega 2000), EP (prazan mesec, bez početnog stanja, bez cene), ST (unos / brisanje -> dashboard).
import { test, expect } from '@playwright/test';
import { setupPage, expectNoConsoleErrors, repoIn } from './helpers.js';

test.afterEach(async ({ page }) => {
  expectNoConsoleErrors(page);
});

const PRICES = { regular: 100000, overtime: 150000, weekend: 180000 };
const seed = (page, entries, { prices = PRICES, balance = null } = {}) => repoIn(page, async ([list, p, b]) => {
  const repo = await globalThis.__testRepo();
  if (p) await repo.setPrices(p);
  if (b) await repo.setBalance(b.year, String(b.total), String(b.usedBefore));
  for (const e of list) await repo.saveEntry(e, { confirmInterruption: true });
}, [entries, prices, balance]);
const work = (date, start = 480, end = 960) => ({ type: 'rad', date, start, end });
const annual = (from, to) => ({ type: 'godisnji', from, to });
const sick = (from, to) => ({ type: 'bolovanje', from, to });

// Priprema podataka, pa učitavanje početne
async function open(page, hash, entries = [], opts = {}, today = '2026-11-29') {
  await setupPage(page, today);
  await page.goto('/#/podesavanja');
  await seed(page, entries, opts);
  await page.goto(`/${hash}`);
  await page.reload();
  await expect(page.locator('#dashboard')).toBeVisible();
}

const totals = async (page) => {
  const dts = await page.locator('#totals dt').allTextContents();
  const dds = await page.locator('#totals dd').allTextContents();
  return Object.fromEntries(dts.map((k, i) => [k, dds[i]]));
};

test.describe('dashboard (REQ-17)', () => {
  test('TC-17.1 UC primer: ukupno 13, potrošeno 2, godišnji 02.–04.12.2026 -> „preostalo 8 (planirano 3)“', async ({ page }) => {
    await open(page, '#/', [annual('2026-12-02', '2026-12-04')], { balance: { year: 2026, total: 13, usedBefore: 2 } });
    await expect(page.locator('#dash-annual')).toHaveText('Godišnji: preostalo 8 (planirano 3)');
  });

  test('TC-17.12 / AC-17.7 EP bez početnog stanja -> „nije podešeno“ sa linkom ka Podešavanjima', async ({ page }) => {
    await open(page, '#/');
    await expect(page.locator('#dash-annual')).toHaveText('Godišnji: nije podešeno · Podesi');
    await page.locator('#dash-annual').getByRole('link', { name: 'Podesi' }).click();
    await expect(page.getByRole('heading', { name: 'Podešavanja' })).toBeVisible();
  });

  test('AC-17.8 / 17.9 bolovanje i radne subote do danas (subota-praznik se broji, nedelja ne)', async ({ page }) => {
    await open(page, '#/', [
      sick('2026-03-02', '2026-03-08'), // pon–ned: 5 dana (TC-17.15)
      sick('2026-11-30', '2026-12-02'), // budući dani se ne broje
      work('2026-05-02'), work('2026-11-28'), work('2026-11-28', 1000, 1100), work('2026-09-06'), work('2025-11-29'),
    ]);
    await expect(page.locator('#dash-sick')).toHaveText('Bolovanje: 5 dana');
    await expect(page.locator('#dash-saturdays')).toHaveText('Radne subote: 2'); // 02.05. (praznik) i 28.11. jednom (TC-17.19)
  });

  test('TC-17.18 BVA rad u subotu 28.11.: danas = 27.11. -> 0 subota; TC-17.14 bolovanje 1 dan -> „1 dan“', async ({ page }) => {
    await open(page, '#/', [work('2026-11-28'), sick('2026-11-27', '2026-11-27')], {}, '2026-11-27');
    await expect(page.locator('#dash-saturdays')).toHaveText('Radne subote: 0');
    await expect(page.locator('#dash-sick')).toHaveText('Bolovanje: 1 dan');
  });

  test('TC-17.20 BVA danas = 01.01.2027 -> pokazatelji za 2027, podaci iz 2026 se ne broje', async ({ page }) => {
    await open(page, '#/', [sick('2026-03-02', '2026-03-06'), work('2026-11-28')], { balance: { year: 2026, total: 13, usedBefore: 0 } }, '2027-01-01');
    await expect(page.locator('#dash-annual')).toHaveText('Godišnji: nije podešeno · Podesi');
    await expect(page.locator('#dash-sick')).toHaveText('Bolovanje: 0 dana');
    await expect(page.locator('#dash-saturdays')).toHaveText('Radne subote: 0');
  });

  test('TC-17.10 ST pokazatelji se ažuriraju posle snimanja i brisanja godišnjeg', async ({ page }) => {
    await open(page, '#/', [], { balance: { year: 2026, total: 13, usedBefore: 2 } });
    await expect(page.locator('#dash-annual')).toHaveText('Godišnji: preostalo 11');
    await page.getByRole('link', { name: '+ Novi unos' }).click();
    await page.locator('.segmented label', { hasText: 'Godišnji' }).click();
    await page.getByLabel('Od', { exact: true }).fill('2026-12-02');
    await page.getByLabel('Do', { exact: true }).fill('2026-12-04');
    await page.getByRole('button', { name: 'Sačuvaj' }).click();
    await expect(page.getByRole('status')).toContainText('Snimljeno');
    await page.getByRole('link', { name: 'Početna' }).click();
    await expect(page.locator('#dash-annual')).toHaveText('Godišnji: preostalo 8 (planirano 3)');
    await page.goto('/#/mesec/2026-12');
    await page.getByRole('link', { name: /Izmeni: Godišnji/ }).click();
    await page.getByRole('button', { name: 'Obriši' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Obriši' }).click();
    await expect(page.locator('#dash-annual')).toHaveText('Godišnji: preostalo 11');
  });

  test('TC-17.21 UC dashboard je vidljiv bez skrolovanja, iznad liste unosa (i sa dugom listom)', async ({ page }) => {
    const many = Array.from({ length: 20 }, (_, i) => work(`2026-11-${String(i + 1).padStart(2, '0')}`));
    await open(page, '#/', many, { balance: { year: 2026, total: 13, usedBefore: 2 } });
    const box = await page.locator('#dashboard').boundingBox();
    const list = await page.locator('#entry-list').boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(667);
    expect(box.y + box.height).toBeLessThanOrEqual(list.y);
    expect(await page.evaluate(() => globalThis.scrollY)).toBe(0);
  });
});

test.describe('pregledi (REQ-12)', () => {
  test('TC-12.1 BVA nedelja 30.03. – 05.04.2026: 7 dana, rad iz oba meseca; mesec mart samo svoje dane', async ({ page }) => {
    await open(page, '#/nedelja/2026-04-01', [work('2026-03-30'), work('2026-04-02')]);
    await expect(page.locator('#period-label')).toHaveText('Nedelja 14/2026: 30.03.2026 – 05.04.2026');
    await expect(page.locator('#week-days li')).toHaveCount(7);
    expect(await totals(page)).toMatchObject({ 'Sati rada': '16:00', Zarada: '16.000,00 RSD' });
    await page.getByRole('link', { name: 'Mesec' }).click();
    await expect(page).toHaveURL(/#\/mesec\/2026-04$/);
    await page.getByRole('link', { name: 'Prethodni mesec' }).click();
    expect(await totals(page)).toMatchObject({ 'Sati rada': '8:00', Zarada: '8.000,00 RSD' });
  });

  test('TC-12.2 BVA nedelja 28.12.2026 – 03.01.2027 je nedelja 53/2026', async ({ page }) => {
    await open(page, '#/nedelja/2027-01-01');
    await expect(page.locator('#period-label')).toHaveText('Nedelja 53/2026: 28.12.2026 – 03.01.2027');
  });

  test('TC-12.3 EP mesec bez unosa -> sve 0', async ({ page }) => {
    await open(page, '#/mesec/2026-02');
    expect(await totals(page)).toEqual({ 'Sati rada': '0:00', Prekovremeno: '0:00', Zarada: '0,00 RSD' });
    await expect(page.locator('#entry-list-empty')).toBeVisible();
  });

  test('TC-12.5 EP nedelja sa radom, godišnjim i bolovanjem -> odvojeni zbirovi po tipu', async ({ page }) => {
    await open(page, '#/nedelja/2026-03-04', [work('2026-03-02', 480, 1080), annual('2026-03-03', '2026-03-04'), sick('2026-03-05', '2026-03-06'), work('2026-03-07', 480, 720)]);
    expect(await totals(page)).toEqual({
      'Sati rada': '14:00', Prekovremeno: '2:00', Godišnji: '2 dana (16:00 h)', Bolovanje: '2 dana (16:00 h)', Zarada: '44.600,00 RSD',
    });
    await expect(page.locator('#week-days li[data-date="2026-03-07"]')).toContainText('4:00 h');
    await expect(page.locator('#week-days li[data-date="2026-03-08"]')).toContainText('vikend');
  });

  test('AC-12.3 / AC-12.4 zbir iz tačnih iznosa (22.000,00, ne 21.999,99); oznaka zaokruživanja samo na mesecu', async ({ page }) => {
    await open(page, '#/nedelja/2026-03-04', [work('2026-03-02', 480, 920), work('2026-03-03', 480, 920), work('2026-03-04', 480, 920)]);
    await expect(page.locator('#week-days li[data-date="2026-03-02"] .day-pay')).toHaveText('7.333,33 RSD');
    expect((await totals(page)).Zarada).toBe('22.000,00 RSD');
    await expect(page.getByText('Zarada je zaokružena na mesečnom nivou.')).toHaveCount(0);
    await page.getByRole('link', { name: 'Mesec' }).click();
    expect((await totals(page)).Zarada).toBe('22.000,00 RSD');
    await expect(page.getByText('Zarada je zaokružena na mesečnom nivou.')).toBeVisible();
  });

  test('AC-09.7 / TC-13.8 EP dan bez cene -> „—“ u nedelji, zbir meseca „Nepotpuno: 1 dan bez cene“', async ({ page }) => {
    await open(page, '#/nedelja/2026-03-04', [work('2026-03-04')], { prices: null });
    await expect(page.locator('#week-days li[data-date="2026-03-04"] .day-pay')).toHaveText('—');
    await page.getByRole('link', { name: 'Mesec' }).click();
    await expect(page.getByText('Nepotpuno: 1 dan bez cene.')).toBeVisible();
  });

  test('dan: praznik sa nazivom, unosi, izmena, prethodni / sledeći dan, dodavanje za taj dan', async ({ page }) => {
    await open(page, '#/dan/2026-11-11', [work('2026-11-11', 780, 900), work('2026-11-11', 480, 720)]);
    await expect(page.locator('#period-label')).toHaveText('sreda 11.11.2026');
    await expect(page.locator('#day-type')).toHaveText('praznik: Dan primirja');
    await expect(page.locator('#day-entries li')).toHaveText([/Rad 08:00–12:00/, /Rad 13:00–15:00/]);
    expect(await totals(page)).toMatchObject({ 'Sati rada': '6:00', Zarada: '10.800,00 RSD' });
    await page.getByRole('link', { name: 'Sledeći' }).click();
    await expect(page.locator('#period-label')).toHaveText('četvrtak 12.11.2026');
    await page.getByRole('link', { name: '+ Dodaj unos za ovaj dan' }).click();
    await expect(page.getByLabel('Datum')).toHaveValue('2026-11-12');
  });

  test('dan u opsegu odsustva: prikazuje odsustvo, bez dugmeta za novi unos', async ({ page }) => {
    await open(page, '#/dan/2026-03-04', [annual('2026-03-02', '2026-03-06')]);
    await expect(page.locator('#day-entries')).toContainText('Godišnji 02.03.2026 – 06.03.2026');
    expect(await totals(page)).toMatchObject({ Godišnji: '1 dan (8:00 h)', Zarada: '8.000,00 RSD' });
    await expect(page.getByRole('link', { name: '+ Dodaj unos za ovaj dan' })).toHaveCount(0);
  });

  test('prelaz između pregleda čuva izabrani dan; aktivni pregled je označen', async ({ page }) => {
    await open(page, '#/dan/2026-03-04');
    await expect(page.getByRole('link', { name: 'Dan', exact: true })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('link', { name: 'Nedelja' }).click();
    await expect(page.locator('#period-label')).toHaveText('Nedelja 10/2026: 02.03.2026 – 08.03.2026');
    await page.getByRole('link', { name: 'Sledeći' }).click();
    await expect(page.locator('#period-label')).toContainText('09.03.2026 – 15.03.2026');
    await page.locator('#week-days li[data-date="2026-03-11"] a').click();
    await expect(page.locator('#period-label')).toHaveText('sreda 11.03.2026');
  });

  test('D-48 BVA prva nedelja opsega 01.–02.01.2000: nema „prethodni“; dan 01.01.2000 nema „prethodni“', async ({ page }) => {
    await open(page, '#/nedelja/2000-01-01');
    await expect(page.locator('#period-label')).toHaveText('Nedelja 52/1999: 01.01.2000 – 02.01.2000');
    await expect(page.locator('#week-days li')).toHaveCount(2);
    await expect(page.getByRole('link', { name: 'Prethodni' })).toHaveCount(0);
    await page.goto('/#/dan/2099-12-31');
    await expect(page.getByRole('link', { name: 'Sledeći' })).toHaveCount(0);
  });

  test('EP neispravan datum u adresi -> danas', async ({ page }) => {
    await open(page, '#/dan/2026-02-30');
    await expect(page.locator('#period-label')).toHaveText('nedelja 29.11.2026');
  });

  for (const hash of ['#/', '#/nedelja/2026-03-04', '#/dan/2026-11-11']) {
    test(`TC-15.3 ${hash}: bez horizontalnog skrolovanja na 375 px`, async ({ page }) => {
      await open(page, hash, [work('2026-11-11'), annual('2026-03-02', '2026-03-06')], { balance: { year: 2026, total: 13, usedBefore: 2 } });
      const [sw, cw] = await page.evaluate(() => [globalThis.document.documentElement.scrollWidth, globalThis.document.documentElement.clientWidth]);
      expect(sw).toBeLessThanOrEqual(cw);
    });
  }
});

test('BVA dan: zarada dana half-up (08:00–08:01 po 1000 = 16,666… -> 16,67)', async ({ page }) => {
  await open(page, '#/dan/2026-03-04', [work('2026-03-04', 480, 481)]);
  expect((await totals(page)).Zarada).toBe('16,67 RSD');
});

test('prelaz iz meseca koji nije tekući u „Dan“ / „Nedelja“ -> prvi dan tog meseca', async ({ page }) => {
  await open(page, '#/mesec/2026-03');
  await page.getByRole('link', { name: 'Dan', exact: true }).click();
  await expect(page.locator('#period-label')).toHaveText('nedelja 01.03.2026');
  await page.goto('/#/mesec/2026-11');
  await page.getByRole('link', { name: 'Dan', exact: true }).click();
  await expect(page.locator('#period-label')).toHaveText('nedelja 29.11.2026'); // tekući mesec -> danas
});
