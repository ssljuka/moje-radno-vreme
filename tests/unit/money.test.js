// T-03: novac (REQ-01 validacija, AC-09.6, D-28, D-32 – D-34).
// Tehnike: BVA (0 / 0,01 / max / max+0,01, granica half-up), EP (formati), poređenje sa float-om.
import { describe, it, expect } from 'vitest';
import {
  parsePrice, workUnits, leaveDayUnits, sumUnits, unitsToPara, formatPara, formatRSD,
  PriceError, MAX_PRICE_PARA, UNITS_PER_PARA,
} from '../../src/core/money.js';

describe('parsePrice (REQ-01, D-33, D-34)', () => {
  it.each([
    ['TC-01.1', '-0,01', PriceError.NEGATIVE],
    ['TC-01.4', '0,001', PriceError.DECIMALS],
  ])('%s BVA %s -> %s', (_id, input, code) => {
    expect(parsePrice(input)).toEqual({ ok: false, code });
  });

  it.each([
    ['TC-01.2', '0', 0],
    ['TC-01.3', '0,01', 1],
    ['TC-01.5', '1250,50', 125050],
    ['TC-01.7', '1250,5', 125050],
    ['TC-01.7', '1250.5', 125050],
    ['', '640', 64000],
    ['', '0.13', 13],
    ['', '1000000', MAX_PRICE_PARA],
    ['TC-01.7b', '1000000,00', MAX_PRICE_PARA],
    ['', '999999,99', MAX_PRICE_PARA - 1],
    ['', ' 640 ', 64000], // okolni razmaci se uklanjaju
  ])('%s BVA/EP %j -> %i para', (_id, input, para) => {
    expect(parsePrice(input)).toEqual({ ok: true, para });
  });

  it.each(['1000000,01', '1000001', '10000000', '99999999,99'])('TC-01.7b BVA %s -> PRICE_MAX', (input) => {
    expect(parsePrice(input)).toEqual({ ok: false, code: PriceError.MAX });
  });

  it.each(['', ' ', '\t'])('TC-01.6 EP prazno %j -> PRICE_EMPTY', (input) => {
    expect(parsePrice(input)).toEqual({ ok: false, code: PriceError.EMPTY });
  });

  it.each(['-5', '-0', '- 5'])('EP negativno %j -> PRICE_NEGATIVE', (input) => {
    expect(parsePrice(input)).toEqual({ ok: false, code: PriceError.NEGATIVE });
  });

  it.each(['1,234', '12.345', '0.001'])('BVA 3 decimale %s -> PRICE_DECIMALS', (input) => {
    expect(parsePrice(input)).toEqual({ ok: false, code: PriceError.DECIMALS });
  });

  it.each([
    ['abc', 'tekst'],
    ['1e3', 'eksponent'],
    ['1.250,50', 'separator hiljada (D-33)'],
    ['1,250.50', 'separator hiljada (US)'],
    ['1 250', 'razmak kao separator hiljada'],
    ['1250,', 'separator bez decimala'],
    [',50', 'bez celog dela'],
    ['007', 'vodeće nule'],
    ['+5', 'znak plus'],
    ['12,5,0', 'dva separatora'],
    ['Infinity', 'Infinity'],
    ['NaN', 'NaN'],
    ['0x1F', 'heksadecimalno'],
    ['٧٥٠', 'ne-ASCII cifre'],
    ['640 RSD', 'sa valutom'],
  ])('TC-01.6/7a EP %j (%s) -> PRICE_FORMAT', (input) => {
    expect(parsePrice(input)).toEqual({ ok: false, code: PriceError.FORMAT });
  });

  it.each([null, undefined, 640, {}])('EP tip %j -> PRICE_FORMAT', (input) => {
    expect(parsePrice(input)).toEqual({ ok: false, code: PriceError.FORMAT });
  });
});

describe('workUnits / leaveDayUnits', () => {
  it('1 minut po 1000 RSD = 16,666… RSD (tačno, bez gubitka)', () => {
    expect(workUnits(1, 100_000)).toBe(10_000_000); // /6000 = 1666,66… para
  });

  it('8h po 1000 RSD = 8.000,00', () => {
    expect(unitsToPara(workUnits(480, 100_000))).toBe(800_000);
  });

  it('TC-09.5/09.6 dan godišnjeg 8.000,00, bolovanja 5.200,00 (cena 1000)', () => {
    expect(unitsToPara(leaveDayUnits(100_000, 100))).toBe(800_000);
    expect(unitsToPara(leaveDayUnits(100_000, 65))).toBe(520_000);
  });

  it('TC-09.9 cena 0 daje 0', () => {
    expect(workUnits(600, 0)).toBe(0);
    expect(leaveDayUnits(0, 65)).toBe(0);
  });

  it('D-34 najgori mesec (31 × 24h po 1.000.000,00) ostaje u bezbednom opsegu', () => {
    const day = workUnits(1440, MAX_PRICE_PARA);
    const month = sumUnits(Array(31).fill(day));
    expect(Number.isSafeInteger(month)).toBe(true);
    expect(unitsToPara(month)).toBe(31 * 24 * MAX_PRICE_PARA);
  });

  it.each([
    [() => workUnits(-1, 100), 'negativni minuti'],
    [() => workUnits(1.5, 100), 'necelobrojni minuti'],
    [() => workUnits(60, -1), 'negativna cena'],
    [() => leaveDayUnits(100, 101), 'procenat > 100'],
    [() => leaveDayUnits(100, 65.5), 'necelobrojni procenat'],
    [() => workUnits(Number.MAX_SAFE_INTEGER, 2), 'prekoračenje'],
  ])('programska greška: %s', (fn) => {
    expect(fn).toThrow(RangeError);
  });
});

describe('zaokruživanje (D-28, half-up)', () => {
  it.each([
    [UNITS_PER_PARA * 7 + 2999, 7], // 7,4999 pare -> 7
    [UNITS_PER_PARA * 7 + 3000, 8], // 7,5 pare -> 8 (half-up)
    [UNITS_PER_PARA * 7 + 3001, 8],
    [0, 0],
    [2999, 0],
    [3000, 1],
  ])('BVA granica half-up: %i jedinica -> %i para', (units, para) => {
    expect(unitsToPara(units)).toBe(para);
  });

  it('TC-09.7 bolovanje po 999,99: tačno 5199,948 -> 5.199,95', () => {
    const units = leaveDayUnits(99_999, 65);
    expect(units / UNITS_PER_PARA).toBeCloseTo(519_994.8, 6);
    expect(formatPara(unitsToPara(units))).toBe('5.199,95');
  });

  it('TC-09.8 1 minut po 1000: tačno 16,666… -> 16,67', () => {
    expect(formatPara(unitsToPara(workUnits(1, 100_000)))).toBe('16,67');
  });

  it('TC-09.11 tri dana po 08:00–15:20 (440 min) po 1000: dan 7.333,33, mesec 22.000,00', () => {
    const day = workUnits(440, 100_000);
    expect(formatPara(unitsToPara(day))).toBe('7.333,33');
    expect(formatPara(unitsToPara(sumUnits([day, day, day])))).toBe('22.000,00');
    // Varijanta A (zbir zaokruženih dana) bi dala 21.999,99 – to NIJE izabrano pravilo
    expect(3 * unitsToPara(day)).toBe(2_199_999);
  });

  it('TC-09.12 30 min po 10,01: tačno 5,005 -> 5,01 (float bi dao 5,00)', () => {
    expect(formatPara(unitsToPara(workUnits(30, 1001)))).toBe('5,01');
    // Dokaz rizika: naivno float računanje + toFixed daje pogrešan rezultat
    expect(((30 / 60) * 10.01).toFixed(2)).toBe('5.00');
  });

  it('TC-09.13 29 min po 10,01: tačno 4,838… -> 4,84', () => {
    expect(formatPara(unitsToPara(workUnits(29, 1001)))).toBe('4,84');
  });

  it('BVA sumUnits: zbir tačno na granici je OK, granica + 1 je prekoračenje', () => {
    expect(sumUnits([Number.MAX_SAFE_INTEGER - 1, 1])).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => sumUnits([Number.MAX_SAFE_INTEGER, 1])).toThrow(RangeError);
  });

  it('sumUnits prazne liste je 0; negativan član je greška', () => {
    expect(sumUnits([])).toBe(0);
    expect(() => sumUnits([5, -1])).toThrow(RangeError);
  });
});

describe('formatPara / formatRSD (D-32)', () => {
  it.each([
    [0, '0,00'],
    [1, '0,01'],
    [99, '0,99'],
    [100, '1,00'],
    [99_999, '999,99'],
    [100_000, '1.000,00'],
    [1_100_000, '11.000,00'],
    [125_050, '1.250,50'],
    [MAX_PRICE_PARA, '1.000.000,00'],
    [115_900_000_00, '115.900.000,00'],
  ])('BVA %i para -> %s', (para, text) => {
    expect(formatPara(para)).toBe(text);
  });

  it('TC-01.7c cena 1250,5 se prikazuje kao 1.250,50 RSD', () => {
    expect(formatRSD(parsePrice('1250,5').para)).toBe('1.250,50 RSD');
  });

  it('round-trip: parsePrice(prikaz bez tačaka) = ista vrednost', () => {
    for (const para of [0, 1, 13, 75_000, 125_050, MAX_PRICE_PARA]) {
      expect(parsePrice(formatPara(para).replaceAll('.', '')).para).toBe(para);
    }
  });

  it.each([-1, 1.5, NaN])('programska greška: %j', (v) => {
    expect(() => formatPara(v)).toThrow(RangeError);
  });
});
