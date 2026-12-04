// T-12: osnova UI-ja i Podešavanja (REQ-01, REQ-17 početno stanje, REQ-15 375 px). WebKit, iPhone SE 375×667.
// Tehnike: ST (prvo pokretanje → upis → Dodeli / Ne sada), EP i BVA (cene i broj dana), UC (reload čuva podatke).
// Unosi bez cene (UI za unos dolazi u T-13) ubacuju se kroz repozitorijum u istu bazu, pa se stranica učitava ponovo.
import { test, expect } from '@playwright/test';
import { setupPage, expectNoConsoleErrors, repoIn } from './helpers.js';

test.beforeEach(async ({ page }) => {
  await setupPage(page);
});

test.afterEach(async ({ page }) => {
  expectNoConsoleErrors(page);
});

const openSettings = async (page) => {
  await page.goto('/#/podesavanja');
  await expect(page.getByRole('heading', { name: 'Podešavanja' })).toBeVisible();
};

const getPrices = (page) => repoIn(page, async () => (await globalThis.__testRepo()).getPrices());
const getBalances = (page) => repoIn(page, async () => (await globalThis.__testRepo()).getBalances());
const entryPrices = (page) => repoIn(page, async () => (await (await globalThis.__testRepo()).listEntries())
  .sort((a, b) => (a.date < b.date ? -1 : 1)).map((e) => e.prices));
const seedTwoWithoutPrice = (page) => repoIn(page, async () => {
  const repo = await globalThis.__testRepo();
  await repo.saveEntry({ type: 'rad', date: '2026-03-04', start: 480, end: 960 });
  await repo.saveEntry({ type: 'rad', date: '2026-03-05', start: 480, end: 960 });
});

const regular = (page) => page.getByLabel('Redovni sat (RSD)');
const overtime = (page) => page.getByLabel('Prekovremeni sat (RSD)');
const weekend = (page) => page.getByLabel('Sat vikendom / praznikom (RSD)');
const savePrices = (page) => page.getByRole('button', { name: 'Sačuvaj cene' }).click();

test.describe('cene (REQ-01)', () => {
  test('TC-01.9 ST prvo pokretanje: sve tri cene „nije određeno“', async ({ page }) => {
    await openSettings(page);
    for (const f of [regular(page), overtime(page), weekend(page)]) await expect(f).toHaveValue('');
    await expect(page.getByText('Sačuvano: nije određeno')).toHaveCount(3);
  });

  test('TC-01.7 / TC-01.7c EP 1250,5 i 1250.5 -> 1.250,50 RSD; UC posle reload-a ostaje', async ({ page }) => {
    await openSettings(page);
    await regular(page).fill('1250,5');
    await overtime(page).fill('1250.5');
    await savePrices(page);
    await expect(page.getByRole('status')).toHaveText('Cene su sačuvane.');
    await expect(regular(page)).toHaveValue('1250,50');
    await expect(page.locator('#price-regular-hint')).toHaveText('Sačuvano: 1.250,50 RSD');
    await expect(page.locator('#price-overtime-hint')).toHaveText('Sačuvano: 1.250,50 RSD');
    await expect(page.locator('#price-weekend-hint')).toHaveText('Sačuvano: nije određeno');
    await page.reload();
    await expect(regular(page)).toHaveValue('1250,50');
    expect(await getPrices(page)).toEqual({ regular: 125050, overtime: 125050, weekend: null });
  });

  for (const [id, input, msg] of [
    ['TC-01.1 BVA', '-0,01', 'negativna'],
    ['TC-01.4 BVA', '0,001', 'dve decimale'],
    ['TC-01.6 EP', 'abc', 'Upiši broj'],
    ['TC-01.6 EP', '1e3', 'Upiši broj'],
    ['TC-01.7a EP', '1.250,50', 'bez tačke za hiljade'],
    ['TC-01.7a EP', '1 250', 'Upiši broj'],
    ['TC-01.7b BVA', '1000000,01', '1.000.000,00'],
  ]) {
    test(`${id} „${input}“ -> odbijeno porukom, sačuvana vrednost ostaje (AC-01.2)`, async ({ page }) => {
      await openSettings(page);
      await regular(page).fill('1000');
      await savePrices(page);
      await expect(page.getByRole('status')).toHaveText('Cene su sačuvane.');
      await regular(page).fill(input);
      await savePrices(page);
      await expect(page.locator('#price-regular-error')).toContainText(msg);
      await expect(regular(page)).toHaveAttribute('aria-invalid', 'true');
      await expect(regular(page)).toBeFocused();
      expect((await getPrices(page)).regular).toBe(100000);
    });
  }

  test('TC-01.2 / 01.3 / 01.7b BVA 0, 0,01 i 1000000,00 -> prihvaćeno', async ({ page }) => {
    await openSettings(page);
    await regular(page).fill('0');
    await overtime(page).fill('0,01');
    await weekend(page).fill('1000000,00');
    await savePrices(page);
    expect(await getPrices(page)).toEqual({ regular: 0, overtime: 1, weekend: 100000000 });
    await expect(page.locator('#price-regular-hint')).toHaveText('Sačuvano: 0,00 RSD');
  });

  test('AC-01.2 EP prazno polje kad je cena već određena -> odbijeno; prazno dok nije određena -> ostaje „nije određeno“', async ({ page }) => {
    await openSettings(page);
    await regular(page).fill('1000');
    await savePrices(page);
    await regular(page).fill('');
    await savePrices(page);
    await expect(page.locator('#price-regular-error')).toContainText('ne može biti prazno');
    await expect(page.locator('#price-overtime-error')).toBeHidden();
    expect(await getPrices(page)).toEqual({ regular: 100000, overtime: null, weekend: null });
  });

  test('ispravka greške uklanja poruku; Enter u polju snima', async ({ page }) => {
    await openSettings(page);
    await regular(page).fill('abc');
    await regular(page).press('Enter');
    await expect(page.locator('#price-regular-error')).toBeVisible();
    await regular(page).fill('900');
    await regular(page).press('Enter');
    await expect(page.locator('#price-regular-error')).toBeHidden();
    await expect(regular(page)).toHaveAttribute('aria-invalid', 'false');
  });
});

test.describe('„Dodeli“ cene unosima bez cene (AC-01.5, D-30)', () => {

  test('TC-01.10 ST 2 unosa bez cene -> redovna cena -> Dodeli: oba dobijaju redovnu, ostale i dalje nedostaju', async ({ page }) => {
    await openSettings(page);
    await seedTwoWithoutPrice(page);
    await page.reload();
    await regular(page).fill('1000');
    await savePrices(page);
    const dlg = page.getByRole('dialog', { name: 'Unosi bez cene' });
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('Cena redovnog sata nedostaje u 2 unosa.');
    await dlg.getByRole('button', { name: 'Dodeli' }).click();
    await expect(dlg).toBeHidden();
    await expect(page.getByRole('status')).toHaveText('Cene su dodeljene za 2 unosa.');
    expect(await entryPrices(page)).toEqual([
      { regular: 100000, overtime: null, weekend: null }, { regular: 100000, overtime: null, weekend: null },
    ]);
  });

  test('TC-01.11 ST isto -> Ne sada: unosi ostaju bez cene', async ({ page }) => {
    await openSettings(page);
    await seedTwoWithoutPrice(page);
    await page.reload();
    await regular(page).fill('1000');
    await savePrices(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Ne sada' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(await entryPrices(page)).toEqual([
      { regular: null, overtime: null, weekend: null }, { regular: null, overtime: null, weekend: null },
    ]);
  });

  test('ST Esc zatvara potvrdu kao „Ne sada“', async ({ page }) => {
    await openSettings(page);
    await seedTwoWithoutPrice(page);
    await page.reload();
    await regular(page).fill('1000');
    await savePrices(page);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    expect((await entryPrices(page))[0].regular).toBeNull();
  });

  test('TC-01.12 ST unos po 1000 + unos bez cene -> 1200 -> Dodeli: prvi 1000, drugi 1200', async ({ page }) => {
    await openSettings(page);
    await repoIn(page, async () => {
      const repo = await globalThis.__testRepo();
      await repo.setPrices({ regular: 100000, overtime: null, weekend: null });
      await repo.saveEntry({ type: 'rad', date: '2026-03-04', start: 480, end: 960 });
      await repo.setPrices({ regular: null, overtime: null, weekend: null });
      await repo.saveEntry({ type: 'rad', date: '2026-03-05', start: 480, end: 960 });
    });
    await page.reload();
    await regular(page).fill('1200');
    await savePrices(page);
    await expect(page.getByRole('dialog')).toContainText('nedostaje u 1 unosu.');
    await page.getByRole('button', { name: 'Dodeli' }).click();
    await expect(page.getByRole('status')).toHaveText('Cene su dodeljene za 1 unos.');
    expect((await entryPrices(page)).map((p) => p.regular)).toEqual([100000, 120000]);
  });

  test('TC-01.13 EP Dodeli cenu 0 -> unosi dobijaju 0 (ne „nije određeno“)', async ({ page }) => {
    await openSettings(page);
    await seedTwoWithoutPrice(page);
    await page.reload();
    await regular(page).fill('0');
    await savePrices(page);
    await page.getByRole('button', { name: 'Dodeli' }).click();
    expect((await entryPrices(page)).map((p) => p.regular)).toEqual([0, 0]);
  });

  test('bez unosa bez cene nema potvrde', async ({ page }) => {
    await openSettings(page);
    await regular(page).fill('1000');
    await savePrices(page);
    await expect(page.getByRole('status')).toHaveText('Cene su sačuvane.');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test.describe('godišnji odmor po godini (REQ-17, P-12, P-13)', () => {
  const total = (page) => page.getByLabel('Ukupno dana godišnjeg');
  const used = (page) => page.getByLabel('Potrošeno pre aplikacije');
  const year = (page) => page.getByLabel('Godina');
  const save = (page) => page.getByRole('button', { name: 'Sačuvaj godišnji' }).click();

  test('UC upis 13 / 2 za tekuću godinu -> lista sa preostalim; reload čuva', async ({ page }) => {
    await openSettings(page);
    await expect(year(page)).toHaveValue('2026');
    await total(page).fill('13');
    await used(page).fill('2');
    await save(page);
    await expect(page.getByRole('status')).toHaveText('Godišnji za 2026. je sačuvan.');
    await expect(page.locator('#balance-list li[data-year="2026"]')).toHaveText('2026: ukupno 13, potrošeno pre 2, upisano 0, preostalo 11');
    await page.reload();
    await expect(total(page)).toHaveValue('13');
    await expect(used(page)).toHaveValue('2');
  });

  test('promena godine popunjava polja sačuvanim vrednostima (ili prazno)', async ({ page }) => {
    await openSettings(page);
    await repoIn(page, async () => (await globalThis.__testRepo()).setBalance(2027, '20', '0'));
    await page.reload();
    await expect(total(page)).toHaveValue('');
    await year(page).fill('2027');
    await year(page).dispatchEvent('change');
    await expect(total(page)).toHaveValue('20');
  });

  for (const [id, t, u, field, msg] of [
    ['TC-17.6 BVA ukupno −1', '-1', '0', 'total', 'ceo broj'],
    ['TC-17.6 BVA ukupno 61', '61', '0', 'total', 'od 0 do 60'],
    ['TC-17.6 BVA ukupno 12,5', '12,5', '0', 'total', 'ceo broj'],
    ['TC-17.5 BVA potrošeno pre = ukupno + 1', '13', '14', 'used', 'ne može biti veće'],
    ['EP prazno ukupno', '', '0', 'total', 'Upiši broj dana'],
  ]) {
    test(`${id} -> odbijeno porukom, ništa nije sačuvano`, async ({ page }) => {
      await openSettings(page);
      await total(page).fill(t);
      await used(page).fill(u);
      await save(page);
      await expect(page.locator(`#balance-${field}-error`)).toContainText(msg);
      expect(await getBalances(page)).toEqual({});
    });
  }

  test('TC-17.6 BVA ukupno 0 i 60 -> prihvaćeno', async ({ page }) => {
    await openSettings(page);
    for (const v of ['0', '60']) {
      await total(page).fill(v);
      await used(page).fill('0');
      await save(page);
      await expect(page.locator('#balance-list li[data-year="2026"]')).toContainText(`ukupno ${v},`);
    }
  });

  test('EP godina van 2000–2099 -> odbijeno', async ({ page }) => {
    await openSettings(page);
    for (const y of ['1999', '2100', '26']) {
      await year(page).fill(y);
      await total(page).fill('10');
      await used(page).fill('0');
      await save(page);
      await expect(page.locator('#balance-year-error')).toContainText('od 2000 do 2099');
    }
  });

  test('TC-17.11 ST smanjenje ukupnog ispod upisanog godišnjeg -> odbijeno (AC-17.6), staro stanje ostaje', async ({ page }) => {
    await openSettings(page);
    await repoIn(page, async () => {
      const repo = await globalThis.__testRepo();
      await repo.setBalance(2026, '13', '0');
      await repo.saveEntry({ type: 'godisnji', from: '2026-03-02', to: '2026-03-06' });
    });
    await page.reload();
    await expect(page.locator('#balance-list li[data-year="2026"]')).toHaveText('2026: ukupno 13, potrošeno pre 0, upisano 5, preostalo 8');
    await total(page).fill('4');
    await save(page);
    await expect(page.locator('#balance-total-error')).toContainText('već upisano 5 dana');
    expect(await getBalances(page)).toEqual({ 2026: { total: 13, usedBefore: 0 } });
  });
});

test.describe('osnova i 375 px (REQ-15)', () => {
  for (const hash of ['#/', '#/podesavanja']) {
    test(`TC-15.3 ${hash}: nema horizontalnog skrolovanja na 375 px`, async ({ page }) => {
      await page.goto(`/${hash}`);
      await expect(page.locator('main h1')).toBeVisible();
      const [sw, cw] = await page.evaluate(() => [globalThis.document.documentElement.scrollWidth, globalThis.document.documentElement.clientWidth]);
      expect(sw).toBeLessThanOrEqual(cw);
    });
  }

  test('navigacija: aktivna stavka je označena, nepoznata ruta vodi na Početnu', async ({ page }) => {
    await page.goto('/#/podesavanja');
    await expect(page.getByRole('link', { name: 'Podešavanja' })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('link', { name: 'Početna' }).click();
    await expect(page.getByRole('heading', { name: 'Početna' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Početna' })).toHaveAttribute('aria-current', 'page');
    await page.goto('/#/nepostoji');
    await expect(page.getByRole('heading', { name: 'Početna' })).toBeVisible();
    await expect(page).toHaveTitle('Moje radno vreme');
  });

  test('polja za unos imaju font ≥ 16 px (iOS ne zumira) i dodirnu visinu ≥ 44 px', async ({ page }) => {
    await openSettings(page);
    const sizes = await page.locator('input, button').evaluateAll((els) => els.map((e) => [parseFloat(globalThis.getComputedStyle(e).fontSize), e.getBoundingClientRect().height]));
    for (const [font, height] of sizes) {
      expect(font).toBeGreaterThanOrEqual(16);
      expect(height).toBeGreaterThanOrEqual(44);
    }
  });
});
