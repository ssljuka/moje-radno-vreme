// T-07: dashboard (REQ-17; D-44 – D-47, P-12, P-13).
// Tehnike: BVA (0 / ukupno / ukupno+1, 60/61, danas = dan unosa / dan pre, 1.1.), EP (tip ulaza, prazni podaci,
// prethodna godina), DT (godina preko granice × početno stanje), ST (unos → prekid / brisanje → preostalo).
import { describe, it, expect } from 'vitest';
import {
  parseBalance, annualSummary, annualLabel, annualDaysInYear, checkAnnualCandidate, checkBalanceChange,
  sickDaysToDate, workedSaturdays, dashboard, BalanceError, MAX_ANNUAL_DAYS,
} from '../../src/core/dashboard.js';
import { planInterruption, InterruptAction } from '../../src/core/leave.js';
import { EntryType } from '../../src/core/entries.js';

let seq = 0;
const annual = (from, to, id = `a${++seq}`) => ({ id, type: EntryType.ANNUAL, from, to, prices: { regular: 100000 } });
const sick = (from, to, id = `s${++seq}`) => ({ id, type: EntryType.SICK, from, to, prices: { regular: 100000 } });
const work = (date, id = `w${++seq}`) => ({ id, type: EntryType.WORK, date, start: 480, end: 960 });
const B = (total, usedBefore) => ({ total, usedBefore });
const TODAY = '2026-11-29';

describe('parseBalance: početno stanje (AC-17.1, P-12)', () => {
  it.each([
    ['TC-17.6 ukupno -1', '-1', '0', false, BalanceError.FORMAT],
    ['TC-17.6 ukupno 0', '0', '0', true],
    ['TC-17.6 ukupno 60', '60', '0', true],
    ['TC-17.6 ukupno 61', '61', '0', false, BalanceError.TOTAL_RANGE],
    ['TC-17.6 ukupno 12,5', '12,5', '0', false, BalanceError.FORMAT],
    ['EP ukupno 12.5', '12.5', '0', false, BalanceError.FORMAT],
    ['EP tekst', 'trinaest', '0', false, BalanceError.FORMAT],
    ['EP prazno', '  ', '0', false, BalanceError.EMPTY],
    ['EP vodeća nula', '013', '0', false, BalanceError.FORMAT],
    ['EP razmaci oko broja', ' 13 ', ' 2 ', true],
    ['EP broj umesto teksta', 13, 2, true],
    ['EP null', null, '0', false, BalanceError.EMPTY],
  ])('%s -> ok = %s', (_d, total, used, ok, code) => {
    const r = parseBalance(total, used);
    expect(r.ok).toBe(ok);
    if (!ok) expect(r).toMatchObject({ code, field: 'total' });
  });

  it.each([
    ['BVA potrošeno pre = 0', '13', '0', true],
    ['BVA potrošeno pre = ukupno', '13', '13', true],
    ['TC-17.5 BVA potrošeno pre = ukupno + 1', '13', '14', false, BalanceError.USED_OVER_TOTAL],
    ['EP potrošeno pre negativno', '13', '-1', false, BalanceError.FORMAT],
    ['EP potrošeno pre decimalno', '13', '1,5', false, BalanceError.FORMAT],
    ['EP potrošeno pre prazno', '13', '', false, BalanceError.EMPTY],
  ])('%s -> ok = %s', (_d, total, used, ok, code) => {
    const r = parseBalance(total, used);
    expect(r.ok).toBe(ok);
    if (ok) expect(r).toEqual({ ok: true, total: Number(total), usedBefore: Number(used) });
    else expect(r).toMatchObject({ code, field: 'usedBefore' });
  });

  it('MAX_ANNUAL_DAYS je 60', () => expect(MAX_ANNUAL_DAYS).toBe(60));
});

describe('stanje godišnjeg (AC-17.2 – AC-17.4, AC-17.7)', () => {
  it('TC-17.1 EP primer: ukupno 13, potrošeno pre 2, godišnji 02.–04.12.2026 -> „preostalo 8 (planirano 3)“', () => {
    const s = annualSummary(2026, B(13, 2), [annual('2026-12-02', '2026-12-04')], TODAY);
    expect(s).toEqual({ year: 2026, configured: true, total: 13, usedBefore: 2, used: 3, remaining: 8, planned: 3 });
    expect(annualLabel(s)).toBe('Godišnji: preostalo 8 (planirano 3)');
  });

  it('TC-17.2 BVA ukupno 13, potrošeno pre 13, bez unosa -> preostalo 0, bez oznake planirano', () => {
    const s = annualSummary(2026, B(13, 13), [], TODAY);
    expect(s.remaining).toBe(0);
    expect(annualLabel(s)).toBe('Godišnji: preostalo 0');
  });

  it('TC-17.12 EP nema početnog stanja -> „nije podešeno“', () => {
    const s = annualSummary(2026, undefined, [annual('2026-12-02', '2026-12-04')], TODAY);
    expect(s).toEqual({ year: 2026, configured: false });
    expect(annualLabel(s)).toBe('Godišnji: nije podešeno');
  });

  it('TC-17.13 BVA danas = 04.12.2026, godišnji 02.–04.12. -> planirano 0 (današnji dan nije planiran)', () => {
    const s = annualSummary(2026, B(13, 2), [annual('2026-12-02', '2026-12-04')], '2026-12-04');
    expect(s).toMatchObject({ remaining: 8, planned: 0 });
    expect(annualLabel(s)).toBe('Godišnji: preostalo 8');
  });

  it('BVA danas = 03.12. -> planirano 1 (samo 04.12.)', () => {
    expect(annualSummary(2026, B(13, 2), [annual('2026-12-02', '2026-12-04')], '2026-12-03').planned).toBe(1);
  });

  it('AC-17.2 prošli i budući dani se oduzimaju; vikend i praznik se ne broje (D-18)', () => {
    // 09.–13.11.2026 sa praznikom 11.11. = 4 dana; 04.–08.12.2026 (pet–uto) = 3 dana
    const s = annualSummary(2026, B(20, 0), [annual('2026-11-09', '2026-11-13'), annual('2026-12-04', '2026-12-08')], TODAY);
    expect(s).toMatchObject({ used: 7, remaining: 13, planned: 3 });
  });

  it('EP bolovanje ne troši godišnji', () => {
    expect(annualSummary(2026, B(13, 0), [sick('2026-12-02', '2026-12-04')], TODAY).remaining).toBe(13);
  });

  it('TC-17.7 EP godišnji 28.12.2026 – 08.01.2027 (8 dana) -> 2026 −4, 2027 −4 (AC-17.3)', () => {
    const e = [annual('2026-12-28', '2027-01-08')];
    expect(annualDaysInYear(e, 2026)).toBe(4);
    expect(annualDaysInYear(e, 2027)).toBe(4);
    expect(annualSummary(2027, B(20, 0), e, '2027-01-05')).toMatchObject({ remaining: 16, planned: 2 });
  });

  it('BVA planirano za godinu posle današnje: svi dani te godine su planirani', () => {
    expect(annualSummary(2027, B(20, 0), [annual('2026-12-28', '2027-01-08')], TODAY).planned).toBe(4);
  });

  it('BVA planirano za godinu pre današnje: 0', () => {
    expect(annualSummary(2026, B(20, 0), [annual('2026-12-28', '2027-01-08')], '2027-01-05').planned).toBe(0);
  });
});

describe('checkAnnualCandidate: preostalo < 0 se odbija (AC-17.5, D-46)', () => {
  // ukupno 13, potrošeno pre 2, upisano 8 dana (02.–11.11.2026, 11.11. praznik) -> preostalo 3
  const base = () => [annual('2026-11-02', '2026-11-12', 'g1')];
  const balances = { 2026: B(13, 2) };

  it('provera osnove: preostalo 3', () => {
    expect(annualSummary(2026, balances[2026], base(), TODAY).remaining).toBe(3);
  });

  it('TC-17.3 BVA novi godišnji od 3 dana -> prihvaćeno, preostalo 0', () => {
    const c = annual('2026-12-02', '2026-12-04');
    expect(checkAnnualCandidate(c, base(), balances)).toEqual({ ok: true });
    expect(annualSummary(2026, balances[2026], [...base(), c], TODAY).remaining).toBe(0);
  });

  it('TC-17.4 BVA novi godišnji od 4 dana -> odbijeno, „preostalo 3“', () => {
    expect(checkAnnualCandidate(annual('2026-12-02', '2026-12-07'), base(), balances))
      .toEqual({ ok: false, code: BalanceError.NEGATIVE_REMAINING, year: 2026, remaining: 3 });
  });

  it('ST izmena postojećeg (isti id) se ne broji dvaput: g1 skraćen ili pomeren je u redu', () => {
    expect(checkAnnualCandidate(annual('2026-12-01', '2026-12-10', 'g1'), base(), balances)).toEqual({ ok: true });
    // bez g1 preostalo je 11; 01.–14.12. = 10 dana (prihvaćeno), 01.–16.12. = 12 dana (odbijeno)
    expect(checkAnnualCandidate(annual('2026-12-01', '2026-12-14', 'g1'), base(), balances)).toEqual({ ok: true });
    expect(checkAnnualCandidate(annual('2026-12-01', '2026-12-16', 'g1'), base(), balances))
      .toMatchObject({ ok: false, remaining: 11 });
  });

  it('TC-17.8 DT preko granice godine, 2027 bez početnog stanja -> provera samo za 2026', () => {
    // 28.12.2026 – 08.01.2027: 4 dana u 2026 -> 3 − 4 < 0 -> odbijeno za 2026
    expect(checkAnnualCandidate(annual('2026-12-28', '2027-01-08'), base(), balances))
      .toMatchObject({ ok: false, year: 2026, remaining: 3 });
    // 30.12.2026 – 08.01.2027: 2 dana u 2026 -> prihvaćeno; 2027 se ne proverava
    expect(checkAnnualCandidate(annual('2026-12-30', '2027-01-08'), base(), balances)).toEqual({ ok: true });
  });

  it('DT preko granice godine, obe godine imaju početno stanje -> prijavljuje se godina koja pada', () => {
    const b = { 2026: B(13, 2), 2027: B(3, 0) };
    expect(checkAnnualCandidate(annual('2026-12-30', '2027-01-08'), base(), b))
      .toEqual({ ok: false, code: BalanceError.NEGATIVE_REMAINING, year: 2027, remaining: 3 });
  });

  it('EP godina bez početnog stanja -> bez provere (AC-17.5)', () => {
    expect(checkAnnualCandidate(annual('2026-12-01', '2026-12-31'), base(), {})).toEqual({ ok: true });
    expect(checkAnnualCandidate(annual('2026-12-01', '2026-12-31'), base(), undefined)).toEqual({ ok: true });
  });

  it('EP bolovanje se ne proverava prema stanju godišnjeg', () => {
    expect(checkAnnualCandidate(sick('2026-12-01', '2026-12-31'), base(), balances)).toEqual({ ok: true });
  });

  it('EP bolovanje se prihvata i kad je stanje godišnjeg već negativno (nekonzistentni podaci)', () => {
    expect(checkAnnualCandidate(sick('2026-12-01', '2026-12-02'), base(), { 2026: B(5, 0) })).toEqual({ ok: true });
  });
});

describe('promene stanja (ST)', () => {
  it('TC-17.9 ST godišnji 02.–11.12. (8 dana), pa bolovanje od 07.12. -> preostalo +5', () => {
    const g = annual('2026-12-02', '2026-12-11', 'g');
    const before = annualSummary(2026, B(13, 0), [g], TODAY).remaining;
    const s = sick('2026-12-07', '2026-12-09');
    const [plan] = planInterruption(s, [g]);
    expect(plan).toMatchObject({ action: InterruptAction.SHORTEN, days: 3 });
    const after = annualSummary(2026, B(13, 0), [{ ...g, to: plan.newTo }, s], TODAY).remaining;
    expect([before, after, after - before]).toEqual([5, 10, 5]);
  });

  it('TC-17.10 ST brisanje godišnjeg -> preostalo se povećava', () => {
    const g = annual('2026-12-02', '2026-12-04');
    expect(annualSummary(2026, B(13, 0), [g], TODAY).remaining).toBe(10);
    expect(annualSummary(2026, B(13, 0), [], TODAY).remaining).toBe(13);
  });

  it.each([
    ['TC-17.11 BVA ukupno ispod iskorišćenog (8 upisano, ukupno 7)', B(7, 0), false],
    ['BVA ukupno = iskorišćeno (8)', B(8, 0), true],
    ['BVA potrošeno pre podignuto tako da preostalo = −1', B(13, 6), false],
    ['BVA potrošeno pre podignuto tako da preostalo = 0', B(13, 5), true],
  ])('%s -> ok = %s (AC-17.6, P-13)', (_d, balance, ok) => {
    const r = checkBalanceChange(2026, balance, [annual('2026-12-02', '2026-12-11')]);
    expect(r.ok).toBe(ok);
    if (!ok) expect(r).toEqual({ ok: false, code: BalanceError.NEGATIVE_REMAINING, year: 2026, used: 8 });
  });
});

describe('bolovanje do danas (AC-17.8)', () => {
  it('TC-17.14 BVA bolovanje 30.11. – 02.12.2026, danas = 01.12. -> 2 (budući dan se ne broji)', () => {
    expect(sickDaysToDate([sick('2026-11-30', '2026-12-02')], '2026-12-01')).toBe(2);
  });

  it('TC-17.15 EP bolovanje pon–ned -> 5 dana (vikend se ne broji)', () => {
    expect(sickDaysToDate([sick('2026-03-02', '2026-03-08')], TODAY)).toBe(5);
  });

  it('TC-17.16 EP bolovanje 2025. godine ne ulazi u 2026', () => {
    expect(sickDaysToDate([sick('2025-03-03', '2025-03-07')], TODAY)).toBe(0);
  });

  it('BVA bolovanje 29.12.2025 – 09.01.2026 -> u 2026 samo 05., 06., 08. i 09.01. (praznici 1., 2. i 7.1.)', () => {
    expect(sickDaysToDate([sick('2025-12-29', '2026-01-09')], TODAY)).toBe(4);
  });

  it('BVA danas = 01.01.2026 (praznik), bolovanje od 29.12.2025 -> 0', () => {
    expect(sickDaysToDate([sick('2025-12-29', '2026-01-09')], '2026-01-01')).toBe(0);
  });

  it('EP godišnji se ne broji kao bolovanje', () => {
    expect(sickDaysToDate([annual('2026-03-02', '2026-03-06')], TODAY)).toBe(0);
  });
});

describe('radne subote do danas (AC-17.9)', () => {
  it.each([
    ['TC-17.18 BVA danas = subota 28.11.', '2026-11-28', 1],
    ['TC-17.18 BVA danas = 27.11.', '2026-11-27', 0],
  ])('%s -> %s', (_d, today, n) => {
    expect(workedSaturdays([work('2026-11-28')], today)).toBe(n);
  });

  it('TC-17.19 EP dva unosa rada iste subote -> subota se broji jednom', () => {
    expect(workedSaturdays([work('2026-11-28'), { ...work('2026-11-28'), start: 1000, end: 1100 }], TODAY)).toBe(1);
  });

  it('EP subota koja je praznik (02.05.2026) se broji; nedelja i radni dan ne', () => {
    expect(workedSaturdays([work('2026-05-02'), work('2026-09-06'), work('2026-11-27')], TODAY)).toBe(1);
  });

  it('EP subota iz prethodne godine se ne broji; BVA 1.1. kao subota (01.01.2028) se broji', () => {
    expect(workedSaturdays([work('2025-11-29')], TODAY)).toBe(0);
    expect(workedSaturdays([work('2028-01-01')], '2028-01-01')).toBe(1);
  });
});

describe('dashboard: tekuća godina (D-44, AC-17.11)', () => {
  const entries = [
    annual('2026-12-02', '2026-12-04'), sick('2026-03-02', '2026-03-04'), work('2026-11-28'), work('2026-11-21'),
  ];

  it('svi pokazatelji za danas = 29.11.2026', () => {
    expect(dashboard(entries, { 2026: B(13, 2) }, TODAY)).toMatchObject({
      year: 2026, annualLabel: 'Godišnji: preostalo 8 (planirano 3)', sickDays: 3, saturdays: 2,
    });
  });

  it('TC-17.20 BVA danas = 01.01.2027 -> pokazatelji za 2027; podaci iz 2026 se ne broje', () => {
    expect(dashboard(entries, { 2026: B(13, 2) }, '2027-01-01')).toEqual({
      year: 2027, annual: { year: 2027, configured: false }, annualLabel: 'Godišnji: nije podešeno', sickDays: 0, saturdays: 0,
    });
  });

  it('EP bez unosa i bez podešavanja', () => {
    expect(dashboard([], undefined, TODAY)).toMatchObject({ annualLabel: 'Godišnji: nije podešeno', sickDays: 0, saturdays: 0 });
  });

  it.each(['', '2026-02-30', '29.11.2026', undefined])('neispravno „danas“ %j -> TypeError', (today) => {
    expect(() => dashboard([], {}, today)).toThrow(TypeError);
  });

  it('neispravan unos -> TypeError', () => {
    expect(() => dashboard([{ id: 'x', type: 'odmor' }], {}, TODAY)).toThrow(TypeError);
  });

  it('ne menja ulazne podatke', () => {
    const snapshot = structuredClone(entries);
    dashboard(entries, { 2026: B(13, 2) }, TODAY);
    expect(entries).toEqual(snapshot);
  });
});
