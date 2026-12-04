// Model unosa i snimak cena (D-12, D-30). Tehnike: EP (tip unosa, null / broj / pogrešan tip), BVA (0, MAX, MAX+1, -1).
import { describe, it, expect } from 'vitest';
import { assertEntryShape, entryPrices, EntryType } from '../../src/core/entries.js';
import { MAX_PRICE_PARA } from '../../src/core/money.js';

const work = (prices) => ({ id: 'w', type: EntryType.WORK, date: '2026-03-04', start: 480, end: 960, prices });
const annual = (prices) => ({ id: 'a', type: EntryType.ANNUAL, from: '2026-03-02', to: '2026-03-06', prices });

describe('assertEntryShape: prices', () => {
  it.each([
    ['EP sve cene određene', { regular: 100000, overtime: 150000, weekend: 180000 }],
    ['EP sve cene null (D-30)', { regular: null, overtime: null, weekend: null }],
    ['EP mešovito (prekovremena nije određena)', { regular: 100000, overtime: null, weekend: 0 }],
    ['BVA 0 i MAX', { regular: 0, overtime: MAX_PRICE_PARA, weekend: 0 }],
    ['EP delimičan objekat (ključ izostavljen)', { regular: 100000 }],
  ])('rad: %s -> prihvaćeno', (_d, prices) => {
    const e = work(prices);
    expect(assertEntryShape(e)).toBe(e);
  });

  it('EP unos bez polja prices -> prihvaćeno (nijedna cena nije određena)', () => {
    const e = work(undefined);
    delete e.prices;
    expect(assertEntryShape(e)).toBe(e);
  });

  it.each([
    ['BVA -1', { regular: -1 }],
    ['BVA MAX + 1', { regular: MAX_PRICE_PARA + 1 }],
    ['EP decimalni broj', { regular: 1000.5 }],
    ['EP string', { regular: '1000' }],
    ['EP NaN', { overtime: NaN }],
    ['EP nepoznat ključ', { regular: 100000, bonus: 1 }],
    ['EP prices = null', null],
    ['EP prices = niz', [100000]],
    ['EP prices = prazan niz', []],
  ])('rad: %s -> TypeError', (_d, prices) => {
    expect(() => assertEntryShape(work(prices))).toThrow(TypeError);
  });

  it('EP odsustvo prihvata samo regular', () => {
    expect(() => assertEntryShape(annual({ regular: 100000 }))).not.toThrow();
    expect(() => assertEntryShape(annual({ regular: null }))).not.toThrow();
    expect(() => assertEntryShape(annual({ regular: 100000, overtime: 150000 }))).toThrow(TypeError);
  });
});

describe('entryPrices', () => {
  it('rad: popunjava ključeve koji nedostaju sa null', () => {
    expect(entryPrices(work({ regular: 100000 }))).toEqual({ regular: 100000, overtime: null, weekend: null });
  });

  it('bez polja prices: sve null', () => {
    const e = annual(undefined);
    delete e.prices;
    expect(entryPrices(e)).toEqual({ regular: null });
  });

  it('cena 0 ostaje 0 (≠ null, AC-09.5)', () => {
    expect(entryPrices(work({ regular: 0, overtime: 0, weekend: 0 }))).toEqual({ regular: 0, overtime: 0, weekend: 0 });
  });

  it('ne menja ulazni unos', () => {
    const e = work({ regular: 100000 });
    const snapshot = structuredClone(e);
    entryPrices(e);
    expect(e).toEqual(snapshot);
  });
});
