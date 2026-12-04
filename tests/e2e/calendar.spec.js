// K5: mesečni kalendar na početnoj (REQ-18; D-57 – D-59). WebKit, 375×667.
// Tehnike: BVA (oblik meseca, granice opsega, 8h, juče / danas / sutra), DT (tip dana × unos, dodir),
// ST (snimanje → izmena → brisanje, prekid godišnjeg, import), UC (navigacija, obe teme), EP / EG (opis, prazan mesec).
import { test, expect } from '@playwright/test';
import { setupPage, expectNoConsoleErrors, repoIn } from './helpers.js';

test.afterEach(async ({ page }) => {
  expectNoConsoleErrors(page);
});

const PRICES = { regular: 100000, overtime: 150000, weekend: 180000 };
const work = (date, start = 420, end = 900) => ({ type: 'rad', date, start, end });
const annual = (from, to) => ({ type: 'godisnji', from, to });
const sick = (from, to) => ({ type: 'bolovanje', from, to });

const seed = (page, entries) => repoIn(page, async ([list, prices]) => {
  const repo = await globalThis.__testRepo();
  await repo.setPrices(prices);
  const ids = [];
  for (const e of list) {
    const r = await repo.saveEntry(e, { confirmInterruption: true });
    if (!r.ok) throw new Error(r.code);
    ids.push(r.entry.id);
  }
  return ids;
}, [entries, PRICES]);

// Otvara kalendar meseca sa zadatim „danas“ i unosima
async function openMonth(page, month, { today = '2026-11-19', entries = [] } = {}) {
  await setupPage(page, today);
  await page.goto(`/#/mesec/${month}`);
  await expect(page.locator('#calendar')).toBeVisible();
  if (entries.length === 0) return [];
  const ids = await seed(page, entries);
  await page.reload();
  await expect(page.locator('#calendar')).toBeVisible();
  return ids;
}

const day = (page, date) => page.locator(`#calendar [data-date="${date}"]`);
const mark = (page, date) => day(page, date).locator('.cal-mark');
const rows = (page) => page.locator('#calendar tbody tr');
const blanksBefore = (page) => page.evaluate(() => {
  const cells = [...globalThis.document.querySelectorAll('#calendar tbody tr:first-child td')];
  return cells.findIndex((td) => td.firstChild);
});
const hasClasses = async (page, date, expected) => {
  const cls = (await day(page, date).getAttribute('class')).split(' ').filter((c) => c.startsWith('is-')).sort();
  expect(cls, date).toEqual([...expected].sort());
};
const style = (locator, prop) => locator.evaluate((el, p) => globalThis.getComputedStyle(el)[p], prop);

test.describe('oblik i navigacija (AC-18.1, AC-18.2)', () => {
  for (const [id, month, blanks, weeks, length] of [
    ['TC-18.1 BVA počinje u ponedeljak', '2026-06', 0, 5, 30],
    ['TC-18.1 BVA počinje u nedelju', '2026-03', 6, 6, 31],
    ['TC-18.2 BVA 4 reda', '2027-02', 0, 4, 28],
    ['TC-18.2 BVA prestupna', '2028-02', 1, 5, 29],
  ]) {
    test(`${id}: ${month}`, async ({ page }) => {
      await openMonth(page, month);
      await expect(page.locator('#calendar thead th')).toHaveText(['Po', 'Ut', 'Sr', 'Če', 'Pe', 'Su', 'Ne']);
      await expect(rows(page)).toHaveCount(weeks);
      await expect(page.locator('#calendar [data-date]')).toHaveCount(length);
      expect(await blanksBefore(page)).toBe(blanks);
    });
  }

  for (const [month, missing, present] of [['2000-01', 'Prethodni mesec', 'Sledeći mesec'], ['2099-12', 'Sledeći mesec', 'Prethodni mesec']]) {
    test(`TC-18.3 BVA ${month}: nema „${missing}“`, async ({ page }) => {
      await openMonth(page, month);
      await expect(page.getByRole('link', { name: missing })).toHaveCount(0);
      await expect(page.getByRole('link', { name: present })).toBeVisible();
    });
  }

  test('TC-18.4 UC strelice menjaju kalendar, zbirove i listu zajedno', async ({ page }) => {
    await openMonth(page, '2026-11', { entries: [work('2026-12-02')] });
    await expect(page.locator('#entry-list-empty')).toBeVisible();
    await page.getByRole('link', { name: 'Sledeći mesec' }).click();
    await expect(page.locator('#month-label')).toHaveText('decembar 2026');
    await hasClasses(page, '2026-12-02', ['is-work']);
    await expect(page.locator('#totals dd').first()).toHaveText('8:00');
    await expect(page.locator('#entry-list li')).toHaveCount(1);
    await page.getByRole('link', { name: 'Prethodni mesec' }).click();
    await expect(page.locator('#month-label')).toHaveText('novembar 2026');
    await expect(day(page, '2026-12-02')).toHaveCount(0);
  });

  test('TC-18.18 EG prikazi „Dan“ i „Nedelja“ nemaju kalendar', async ({ page }) => {
    await openMonth(page, '2026-11');
    for (const name of ['Dan', 'Nedelja']) {
      await page.locator('.view-switch').getByRole('link', { name }).click();
      await expect(page.locator('.view-switch a[aria-current="page"]')).toHaveText(name);
      await expect(page.locator('#calendar')).toHaveCount(0);
    }
  });
});

test.describe('oznake dana (AC-18.3 – AC-18.10)', () => {
  test('TC-18.5 DT rad radnim danom / subotom / na praznik', async ({ page }) => {
    await openMonth(page, '2026-11', { entries: ['2026-11-04', '2026-11-07', '2026-11-11'].map((d) => work(d)) });
    await hasClasses(page, '2026-11-04', ['is-work']);
    await hasClasses(page, '2026-11-07', ['is-work']);
    await hasClasses(page, '2026-11-11', ['is-work', 'is-holiday']);
  });

  test('TC-18.6 BVA 7:59 / 8:00 / 8:01 / dva unosa 4:00 + 4:01', async ({ page }) => {
    await openMonth(page, '2026-11', {
      entries: [work('2026-11-02', 420, 899), work('2026-11-03', 420, 900), work('2026-11-04', 420, 901), work('2026-11-05', 420, 660), work('2026-11-05', 720, 961)],
    });
    for (const [d, text] of [['02', ''], ['03', ''], ['04', '+'], ['05', '+']]) await expect(mark(page, `2026-11-${d}`)).toHaveText(text);
  });

  test('TC-18.7 DT bolovanje čet–uto: radni dani „B“, vikend bez boje i slova', async ({ page }) => {
    await openMonth(page, '2026-03', { entries: [sick('2026-03-05', '2026-03-10')] });
    for (const d of ['05', '06', '09', '10']) {
      await hasClasses(page, `2026-03-${d}`, ['is-sick']);
      await expect(mark(page, `2026-03-${d}`)).toHaveText('B');
    }
    for (const d of ['07', '08']) {
      await hasClasses(page, `2026-03-${d}`, []);
      await expect(mark(page, `2026-03-${d}`)).toHaveText('');
    }
  });

  test('TC-18.8 DT godišnji preko praznika: praznik bez zelene i bez „G“', async ({ page }) => {
    await openMonth(page, '2026-11', { entries: [annual('2026-11-10', '2026-11-12')] });
    await expect(mark(page, '2026-11-10')).toHaveText('G');
    await hasClasses(page, '2026-11-11', ['is-holiday']);
    await expect(mark(page, '2026-11-11')).toHaveText('');
    await expect(mark(page, '2026-11-12')).toHaveText('G');
  });

  test('TC-18.9 BVA godišnji juče – sutra: sutra svetlija zelena', async ({ page }) => {
    await openMonth(page, '2026-11', { entries: [annual('2026-11-18', '2026-11-20')] });
    await hasClasses(page, '2026-11-18', ['is-annual']);
    await hasClasses(page, '2026-11-19', ['is-annual', 'is-today']);
    await hasClasses(page, '2026-11-20', ['is-planned']);
    const green = async (d) => (await style(day(page, d), 'backgroundColor')).match(/\d+/g).slice(0, 3).map(Number);
    const sum = (c) => c.reduce((a, b) => a + b, 0);
    const [past, planned] = [await green('2026-11-18'), await green('2026-11-20')];
    expect(sum(planned)).toBeGreaterThan(sum(past));
    for (const c of [past, planned]) expect(c[1]).toBeGreaterThan(Math.max(c[0], c[2])); // zelena preovlađuje
  });

  test('TC-18.10 EP buduće bolovanje ima istu boju kao prošlo', async ({ page }) => {
    await openMonth(page, '2026-11', { entries: [sick('2026-11-04', '2026-11-04'), sick('2026-11-25', '2026-11-25')] });
    await hasClasses(page, '2026-11-25', ['is-sick']);
    expect(await style(day(page, '2026-11-25'), 'backgroundColor')).toBe(await style(day(page, '2026-11-04'), 'backgroundColor'));
  });

  test('TC-18.11 EP današnji dan: okvir bez unosa i uz oznaku rada', async ({ page }) => {
    await openMonth(page, '2026-11');
    const frame = () => style(day(page, '2026-11-19'), 'borderTopColor');
    const none = await style(day(page, '2026-11-18'), 'borderTopColor');
    await hasClasses(page, '2026-11-19', ['is-today']);
    expect(await frame()).not.toBe(none);
    await expect(day(page, '2026-11-19')).toHaveAttribute('aria-current', 'date');
    await seed(page, [work('2026-11-19')]);
    await page.reload();
    await hasClasses(page, '2026-11-19', ['is-today', 'is-work']);
    expect(await frame()).not.toBe(none);
  });

  test('TC-18.12 / AC-18.8 / AC-18.10 EP mesec bez unosa: samo praznik i danas; legenda', async ({ page }) => {
    await openMonth(page, '2026-11');
    await expect(page.locator('#calendar :is(.is-work, .is-sick, .is-annual, .is-planned)')).toHaveCount(0);
    await expect(page.locator('#calendar .is-holiday')).toHaveCount(1);
    const underline = (await style(day(page, '2026-11-11').locator('.cal-num'), 'borderBottomColor')).match(/\d+/g).map(Number);
    expect(underline[1]).toBeGreaterThan(80); // narandžasta, ne crvena (D-58)
    await expect(page.locator('.cal-legend li')).toHaveText(['rad', 'Bbolovanje', 'Ggodišnji', 'Gplaniran godišnji', '1praznik', '+prekovremeno']);
  });

  test('TC-18.16 EG opis dana (ime linka za VoiceOver)', async ({ page }) => {
    await openMonth(page, '2026-11', { entries: [work('2026-11-19', 420, 1020), annual('2026-11-23', '2026-11-23'), sick('2026-11-24', '2026-11-24')] });
    for (const [d, name] of [
      ['19', 'četvrtak 19.11.2026, danas, rad 10:00 h, prekovremeno 2:00'],
      ['11', 'sreda 11.11.2026, praznik: Dan primirja'],
      ['23', 'ponedeljak 23.11.2026, planiran godišnji'],
      ['24', 'utorak 24.11.2026, bolovanje'],
      ['03', 'utorak 03.11.2026'],
    ]) await expect(day(page, `2026-11-${d}`)).toHaveAccessibleName(name);
  });
});

test.describe('dodir na dan (AC-18.11)', () => {
  const entries = [work('2026-11-04'), sick('2026-11-12', '2026-11-16')];
  for (const [what, date, hash] of [
    ['prazan radni dan', '2026-11-03', 'unos'], ['prazan vikend', '2026-11-08', 'unos'],
    ['dan sa radom', '2026-11-04', 'dan'], ['dan odsustva', '2026-11-12', 'dan'], ['vikend unutar odsustva', '2026-11-14', 'dan'],
  ]) {
    test(`TC-18.13 DT ${what} -> #/${hash}/${date}`, async ({ page }) => {
      await openMonth(page, '2026-11', { entries });
      await day(page, date).tap();
      await expect(page).toHaveURL(new RegExp(`#/${hash}/${date}$`));
      if (hash === 'unos') {
        await expect(page.getByLabel('Datum')).toHaveValue(date);
        await expect(page.getByLabel('Početak')).toHaveValue('07:00');
      } else {
        await expect(page.locator('.view-switch a[aria-current="page"]')).toHaveText('Dan');
      }
    });
  }
});

test.describe('ažuriranje (AC-18.14)', () => {
  test('TC-18.14 ST snimanje -> izmena datuma -> brisanje', async ({ page }) => {
    await openMonth(page, '2026-11');
    await day(page, '2026-11-03').tap();
    await page.getByRole('button', { name: 'Sačuvaj' }).click();
    await expect(page.getByRole('status')).toContainText('Snimljeno.');
    await page.getByRole('link', { name: 'Početna' }).click();
    await hasClasses(page, '2026-11-03', ['is-work']);
    await page.getByRole('link', { name: /^Izmeni:/ }).click();
    await page.getByLabel('Datum').fill('2026-11-05');
    await page.getByRole('button', { name: 'Sačuvaj' }).click();
    await expect(page).toHaveURL(/#\/mesec\/2026-11$/);
    await hasClasses(page, '2026-11-05', ['is-work']);
    await hasClasses(page, '2026-11-03', []);
    await page.getByRole('link', { name: /^Izmeni:/ }).click();
    await page.getByRole('button', { name: 'Obriši' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Obriši' }).click();
    await expect(page).toHaveURL(/#\/mesec\/2026-11$/);
    await hasClasses(page, '2026-11-05', []);
  });

  test('TC-18.15 ST bolovanje kroz formu prekida godišnji -> od početka bolovanja dani su crveni', async ({ page }) => {
    await openMonth(page, '2026-11', { entries: [annual('2026-11-02', '2026-11-06')] });
    await page.getByRole('link', { name: '+ Novi unos' }).click();
    await page.locator('.segmented label', { hasText: 'Bolovanje' }).click();
    await page.getByLabel('Od', { exact: true }).fill('2026-11-04');
    await page.getByLabel('Do', { exact: true }).fill('2026-11-05');
    await page.getByRole('button', { name: 'Sačuvaj' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Snimi bolovanje' }).click();
    await expect(page.getByRole('status')).toContainText('Snimljeno');
    await page.getByRole('link', { name: 'Početna' }).click();
    for (const [d, m] of [['02', 'G'], ['03', 'G'], ['04', 'B'], ['05', 'B'], ['06', '']]) await expect(mark(page, `2026-11-${d}`)).toHaveText(m);
  });

  test('AC-18.14 ST posle importa uvezeni dan je obeležen', async ({ page }) => {
    await openMonth(page, '2026-11');
    await page.getByRole('link', { name: 'Podaci' }).click();
    const csv = 'Normal: Begin,Normal: End,Overtime,Normal hours Hourly cost -  RSD,Overtime Hourly cost -  RSD,Job\n04/11/2026 07:00,04/11/2026 15:00,-,1000,-,""';
    await page.locator('#import-file').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.getByRole('dialog').getByRole('button', { name: 'Uvezi' }).click();
    await expect(page).toHaveURL(/#\/mesec\/2026-11$/);
    await hasClasses(page, '2026-11-04', ['is-work']);
  });
});

test.describe('ekran 375 px (AC-18.13)', () => {
  const entries = [work('2026-11-02'), work('2026-11-11'), sick('2026-11-12', '2026-11-13'), annual('2026-11-18', '2026-11-20')];
  for (const colorScheme of ['light', 'dark']) {
    test(`TC-18.17 UC ${colorScheme}: bez skrolovanja u stranu, polja ≥ 44 px, kontrast ≥ 4,5, dashboard vidljiv`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await openMonth(page, '2026-11', { entries });
      const m = await page.evaluate(() => {
        const doc = globalThis.document;
        const css = (el) => globalThis.getComputedStyle(el);
        const lum = (color) => {
          const [r, g, b] = color.match(/\d+/g).slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const card = css(doc.querySelector('#calendar').closest('.card')).backgroundColor;
        const cells = [...doc.querySelectorAll('#calendar [data-date]')];
        const contrast = cells.map((el) => {
          const bg = css(el).backgroundColor;
          const [lo, hi] = [lum(css(el).color), lum(bg === 'rgba(0, 0, 0, 0)' ? card : bg)].sort((a, b) => a - b);
          return (hi + 0.05) / (lo + 0.05);
        });
        const boxes = cells.map((el) => el.getBoundingClientRect());
        return {
          width: Math.min(...boxes.map((b) => b.width)), height: Math.min(...boxes.map((b) => b.height)), contrast: Math.min(...contrast),
          overflow: doc.documentElement.scrollWidth - doc.documentElement.clientWidth,
          dashBottom: doc.querySelector('#dashboard').getBoundingClientRect().bottom,
          order: ['#dashboard', '#calendar', '#entry-list'].map((s) => doc.querySelector(s).getBoundingClientRect().top),
          viewport: globalThis.innerHeight,
        };
      });
      expect(m.overflow).toBeLessThanOrEqual(0);
      expect(m.width).toBeGreaterThanOrEqual(44);
      expect(m.height).toBeGreaterThanOrEqual(44);
      expect(m.contrast).toBeGreaterThanOrEqual(4.5);
      expect(m.dashBottom).toBeLessThanOrEqual(m.viewport);
      expect(m.order).toEqual([...m.order].sort((a, b) => a - b));
    });
  }
});
