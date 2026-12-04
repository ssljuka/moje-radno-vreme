// T-01: datumi (REQ-02, D-35). Tehnike: BVA (granice godina, meseci, dana, prestupne godine), EP (formati).
import { describe, it, expect } from 'vitest';
import {
  parseIsoDate, isLeapYear, daysInMonth, addDays, dayOfWeek, daysBetween, isoFromParts, DateError,
} from '../../src/core/date.js';

describe('parseIsoDate', () => {
  it('validan datum vraća delove', () => {
    expect(parseIsoDate('2026-05-07')).toEqual({ ok: true, iso: '2026-05-07', year: 2026, month: 5, day: 7 });
  });

  // TC-02.5 BVA granice opsega 2000–2099
  it.each([
    ['1999-12-31', false],
    ['2000-01-01', true],
    ['2099-12-31', true],
    ['2100-01-01', false],
  ])('TC-02.5 BVA %s -> ok=%s', (iso, ok) => {
    const r = parseIsoDate(iso);
    expect(r.ok).toBe(ok);
    if (!ok) expect(r.code).toBe(DateError.OUT_OF_RANGE);
  });

  it('TC-02.6 EP budući datum je dozvoljen (nema provere u odnosu na danas)', () => {
    expect(parseIsoDate('2099-06-15').ok).toBe(true);
  });

  it('TC-02.7 BVA kraj odsustva 2100-01-02 je van opsega', () => {
    expect(parseIsoDate('2100-01-02')).toEqual({ ok: false, code: DateError.OUT_OF_RANGE });
  });

  // TC-02.4 i BVA: datumi koji ne postoje u kalendaru
  it.each([
    '2026-02-30', '2026-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-01-00', '2026-01-32',
  ])('TC-02.4 BVA nepostojeći datum %s -> DATE_INVALID', (iso) => {
    expect(parseIsoDate(iso)).toEqual({ ok: false, code: DateError.INVALID });
  });

  // BVA: prestupne godine (pravilo 4/100/400)
  it.each([
    ['2028-02-29', true],
    ['2000-02-29', true], // deljivo sa 400
    ['2027-02-29', false],
  ])('BVA prestupna godina %s -> ok=%s', (iso, ok) => {
    expect(parseIsoDate(iso).ok).toBe(ok);
  });

  // EP: neispravni formati
  it.each([
    '2026-5-7', '07/05/2026', '2026-05-07T00:00', '20260507', '2026/05/07', ' 2026-05-07', '', 'abcd-ef-gh',
  ])('EP format %j -> DATE_FORMAT', (input) => {
    expect(parseIsoDate(input)).toEqual({ ok: false, code: DateError.FORMAT });
  });

  it.each([null, undefined, 20260507, new Date()])('EP tip %j -> DATE_FORMAT', (input) => {
    expect(parseIsoDate(input)).toEqual({ ok: false, code: DateError.FORMAT });
  });
});

describe('isLeapYear / daysInMonth', () => {
  it.each([[2024, true], [2026, false], [2000, true], [1900, false], [2100, false]])('%i -> %s', (y, leap) => {
    expect(isLeapYear(y)).toBe(leap);
  });

  it.each([[2028, 2, 29], [2026, 2, 28], [2026, 4, 30], [2026, 12, 31]])('%i-%i ima %i dana', (y, m, n) => {
    expect(daysInMonth(y, m)).toBe(n);
  });
});

describe('dayOfWeek (ISO: 1 = pon … 7 = ned)', () => {
  it.each([
    ['2026-03-02', 1], // ponedeljak
    ['2026-11-11', 3], // sreda
    ['2026-11-28', 6], // subota
    ['2026-11-29', 7], // nedelja
    ['2000-01-01', 6], // subota
    ['2099-12-31', 4], // četvrtak
  ])('%s -> %i', (iso, dow) => {
    expect(dayOfWeek(iso)).toBe(dow);
  });
});

describe('addDays / daysBetween', () => {
  it.each([
    ['2026-12-31', 1, '2027-01-01'], // prelaz godine
    ['2028-02-28', 1, '2028-02-29'], // prestupna
    ['2026-02-28', 1, '2026-03-01'],
    ['2026-03-29', 1, '2026-03-30'], // dan promene sata (P-03)
    ['2026-10-25', 1, '2026-10-26'], // dan promene sata (P-03)
    ['2026-01-01', -1, '2025-12-31'],
    ['2026-05-07', 0, '2026-05-07'],
    ['2026-01-01', 365, '2027-01-01'],
  ])('%s + %i = %s', (iso, n, expected) => {
    expect(addDays(iso, n)).toBe(expected);
    expect(daysBetween(iso, expected)).toBe(n);
  });

  it('neispravan ulaz je programska greška', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow(TypeError);
    expect(() => addDays('2026-05-07', 1.5)).toThrow(TypeError);
    expect(() => dayOfWeek('xx')).toThrow(TypeError);
  });
});

describe('isoFromParts', () => {
  it('preliva mesec i dan (potrebno za računanje Vaskrsa)', () => {
    expect(isoFromParts(2027, 4, 31)).toBe('2027-05-01');
    expect(isoFromParts(2026, 5, 7)).toBe('2026-05-07');
  });

  it('odbija dvocifrenu godinu (Date.UTC bi je protumačio kao 19xx)', () => {
    expect(() => isoFromParts(26, 5, 7)).toThrow(TypeError);
  });
});
