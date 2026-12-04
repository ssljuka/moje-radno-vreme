// T-06b: zbirovi perioda, ISO nedelja i mesec (REQ-09, REQ-12; AC-08.3, AC-09.7, D-28, P-05).
// Tehnike: BVA (granica meseca, godine, opsega 2000–2099; zaokruživanje), EP (prazan mesec, tipovi unosa),
// differential testing (zbir perioda prema computeDay za svaki dan).
import { describe, it, expect } from 'vitest';
import { computeDay, computePeriod, computeWeek, computeMonth, indexByDate } from '../../src/core/calc.js';
import { EntryType } from '../../src/core/entries.js';
import { isoWeek } from '../../src/core/calendar.js';
import { unitsToPara, formatPara } from '../../src/core/money.js';

const P = { regular: 100000, overtime: 150000, weekend: 180000 };
const NONE = { regular: null, overtime: null, weekend: null };
const h = (hh, mm = 0) => hh * 60 + mm;
let seq = 0;
const work = (date, start, end, prices = P) => ({ id: `w${++seq}`, type: EntryType.WORK, date, start, end, prices });
const annual = (from, to, regular = P.regular) => ({ id: `a${++seq}`, type: EntryType.ANNUAL, from, to, prices: { regular } });
const sick = (from, to, regular = P.regular) => ({ id: `s${++seq}`, type: EntryType.SICK, from, to, prices: { regular } });
const rsdPara = (amount) => amount * 100;
const M = (day) => `2026-03-${String(day).padStart(2, '0')}`;

describe('zarada meseca: tačan zbir, jedno zaokruživanje (D-28, AC-12.3)', () => {
  it('TC-09.7 BVA jedini unos: bolovanje 1 dan po 999,99 -> mesec 5.199,95', () => {
    const t = computeMonth(2026, 3, [sick(M(4), M(4), 99999)]).totals;
    expect(formatPara(t.para)).toBe('5.199,95');
  });

  it('TC-09.8 BVA jedini unos: 08:00–08:01 po 1000 -> mesec 16,67', () => {
    expect(formatPara(computeMonth(2026, 3, [work(M(4), h(8), h(8, 1))]).totals.para)).toBe('16,67');
  });

  it('TC-09.11 BVA 3 dana × 7.333,33 -> mesec 22.000,00, a ne zbir prikazanih 21.999,99', () => {
    const r = computeMonth(2026, 3, [M(2), M(3), M(4)].map((d) => work(d, h(8), h(15, 20))));
    const shownSum = r.days.reduce((s, d) => s + unitsToPara(d.units), 0);
    expect(formatPara(shownSum)).toBe('21.999,99');
    expect(formatPara(r.totals.para)).toBe('22.000,00');
  });

  it('AC-12.3 i nedelja se računa iz tačnih iznosa: ista 3 dana -> 22.000,00', () => {
    const r = computeWeek(M(4), [M(2), M(3), M(4)].map((d) => work(d, h(8), h(15, 20))));
    expect(formatPara(r.totals.para)).toBe('22.000,00');
  });

  it.each([
    ['TC-09.12', 30, '5,01'],
    ['TC-09.13', 29, '4,84'],
  ])('%s BVA jedini unos %s min po 10,01 -> mesec %s (half-up)', (_id, min, text) => {
    const price = { regular: 1001, overtime: 1001, weekend: 1001 };
    expect(formatPara(computeMonth(2026, 3, [work(M(4), h(8), h(8) + min, price)]).totals.para)).toBe(text);
  });
});

describe('nepotpun zbir (AC-09.7, D-30)', () => {
  it('TC-09.17 EP 2 dana po 8.000 + 1 dan bez cene -> 16.000,00, nepotpuno, 1 dan bez cene', () => {
    const r = computeMonth(2026, 3, [work(M(2), h(8), h(16)), work(M(3), h(8), h(16)), work(M(4), h(8), h(16), NONE)]);
    expect(r.totals).toMatchObject({ para: rsdPara(16000), incomplete: true, missingPriceDays: 1, workMinutes: 3 * 480 });
  });

  it('BVA 0 dana bez cene -> nije nepotpuno; cena 0 ne pravi nepotpun zbir', () => {
    const zero = { regular: 0, overtime: 0, weekend: 0 };
    expect(computeMonth(2026, 3, [work(M(2), h(8), h(16), zero)]).totals)
      .toMatchObject({ para: 0, incomplete: false, missingPriceDays: 0 });
  });

  it('EP odsustvo bez cene broji svaki svoj dan kao dan bez cene (vikend u opsegu ne)', () => {
    // pet 06.03. – pon 09.03.: 2 dana odsustva
    expect(computeMonth(2026, 3, [annual(M(6), M(9), null)]).totals)
      .toMatchObject({ annualDays: 2, missingPriceDays: 2, incomplete: true, para: 0 });
  });
});

describe('nedelja i mesec (AC-12.1, AC-12.2)', () => {
  const entries = [work(M(30), h(8), h(16)), work('2026-04-02', h(8), h(16))];

  it('TC-12.1 BVA nedelja 30.3. – 5.4.2026: 7 dana, sadrži rad iz oba meseca', () => {
    const w = computeWeek('2026-04-01', entries);
    expect([w.from, w.to, w.days.length]).toEqual([M(30), '2026-04-05', 7]);
    expect(w.totals.workMinutes).toBe(960);
  });

  it('TC-12.1 mart sadrži 30. i 31.3. i samo rad iz marta; april samo rad iz aprila', () => {
    const march = computeMonth(2026, 3, entries);
    expect(march.days.slice(-2).map((d) => d.date)).toEqual([M(30), M(31)]);
    expect(march.totals.workMinutes).toBe(480);
    expect(computeMonth(2026, 4, entries).totals.workMinutes).toBe(480);
  });

  it('TC-12.2 BVA nedelja 28.12.2026 – 03.01.2027 je ISO nedelja 53 godine 2026, 7 dana', () => {
    const w = computeWeek('2027-01-01', []);
    expect([w.from, w.to, w.days.length]).toEqual(['2026-12-28', '2027-01-03', 7]);
    expect(isoWeek(w.from)).toEqual({ year: 2026, week: 53 });
  });

  it.each([
    ['BVA nedelja', '2026-03-08'],
    ['BVA ponedeljak', '2026-03-02'],
  ])('%s kao ulaz daje istu nedelju pon 02.03. – ned 08.03.', (_d, iso) => {
    expect([computeWeek(iso, []).from, computeWeek(iso, []).to]).toEqual([M(2), M(8)]);
  });

  it('TC-12.3 EP mesec bez unosa -> sve 0', () => {
    const r = computeMonth(2026, 3, []);
    expect(r.days).toHaveLength(31);
    expect(r.totals).toEqual({
      workMinutes: 0, regularMinutes: 0, overtimeMinutes: 0, annualDays: 0, annualMinutes: 0,
      sickDays: 0, sickMinutes: 0, missingPriceDays: 0, units: 0, para: 0, incomplete: false,
    });
  });

  it.each([
    ['TC-12.4 BVA februar 2028 (prestupna)', 2028, 2, 29],
    ['BVA februar 2026', 2026, 2, 28],
    ['BVA april', 2026, 4, 30],
    ['BVA decembar', 2026, 12, 31],
  ])('%s -> %s dana', (_d, y, m, _n) => {
    expect(computeMonth(y, m, []).days).toHaveLength(_n);
  });

  it('TC-12.5 EP nedelja sa radom, godišnjim i bolovanjem -> odvojeni zbirovi po tipu (P-05)', () => {
    const w = computeWeek(M(4), [
      work(M(2), h(8), h(18)), // pon 10h: 8h×1000 + 2h×1500 = 11.000
      annual(M(3), M(4)), // 2 × 8.000
      sick(M(5), M(6)), // 2 × 5.200
      work(M(7), h(8), h(12)), // sub 4h × 1800 = 7.200
    ]);
    expect(w.totals).toEqual({
      workMinutes: 840, regularMinutes: 720, overtimeMinutes: 120,
      annualDays: 2, annualMinutes: 960, sickDays: 2, sickMinutes: 960,
      missingPriceDays: 0, units: rsdPara(44600) * 6000, para: rsdPara(44600), incomplete: false,
    });
  });

  it('AC-08.3 prekovremeno nedelje je zbir dnevnih: 2 dana × 9h -> 2h (ne iz nedeljnog zbira 18h)', () => {
    expect(computeWeek(M(4), [work(M(2), h(8), h(17)), work(M(3), h(8), h(17))]).totals.overtimeMinutes).toBe(120);
  });
});

describe('odsustvo preko granice perioda', () => {
  it('BVA godišnji 30.03. – 03.04.2026: mart 2 dana, april 3 dana', () => {
    const e = [annual(M(30), '2026-04-03')];
    expect(computeMonth(2026, 3, e).totals).toMatchObject({ annualDays: 2, para: rsdPara(16000) });
    expect(computeMonth(2026, 4, e).totals).toMatchObject({ annualDays: 3, para: rsdPara(24000) });
  });

  it('BVA godišnji 28.12.2026 – 08.01.2027 (TC-05.8): decembar 4 dana, januar 4 dana', () => {
    const e = [annual('2026-12-28', '2027-01-08')];
    expect(computeMonth(2026, 12, e).totals.annualDays).toBe(4);
    expect(computeMonth(2027, 1, e).totals.annualDays).toBe(4);
  });

  it('BVA odsustvo počinje pre perioda i završava se posle njega', () => {
    expect(computeMonth(2026, 3, [sick('2026-02-23', '2026-04-03')]).totals.sickDays).toBe(22);
  });

  it('EP unosi van perioda se ignorišu', () => {
    const e = [work('2026-02-27', h(8), h(16)), annual('2026-04-06', '2026-04-08'), work('2026-04-01', h(8), h(16))];
    expect(computeMonth(2026, 3, e).totals).toMatchObject({ workMinutes: 0, annualDays: 0, para: 0 });
  });
});

describe('differential: computePeriod prema computeDay', () => {
  it('svaki dan perioda je jednak computeDay nad svim unosima (indeks ne gubi i ne duplira unose)', () => {
    const all = [
      work(M(2), h(8), h(12)), work(M(2), h(13), h(19)), work(M(7), h(8), h(18)), work(M(31), h(6), h(16), NONE),
      annual('2026-02-26', M(4)), sick(M(9), M(13)), annual(M(23), '2026-04-07', null),
    ];
    const r = computePeriod('2026-02-20', '2026-04-10', all);
    expect(r.days).toHaveLength(50);
    for (const day of r.days) expect(day).toEqual(computeDay(day.date, all));
  });
});

describe('granice opsega 2000–2099 (D-35) i neispravan ulaz', () => {
  it('D-48 BVA prva nedelja: 01.01.2000. (subota) -> 01.01. – 02.01.2000 (nedelja se seče na opseg)', () => {
    const w = computeWeek('2000-01-01', []);
    expect([w.from, w.to, w.days.length]).toEqual(['2000-01-01', '2000-01-02', 2]);
  });

  it('D-48 BVA poslednja nedelja: 31.12.2099. (četvrtak) -> 28.12. – 31.12.2099', () => {
    const w = computeWeek('2099-12-31', []);
    expect([w.from, w.to, w.days.length]).toEqual(['2099-12-28', '2099-12-31', 4]);
  });

  it('BVA januar 2000 i decembar 2099 se računaju', () => {
    expect(computeMonth(2000, 1, []).days).toHaveLength(31);
    expect(computeMonth(2099, 12, []).days).toHaveLength(31);
  });

  it('BVA od = do -> 1 dan', () => {
    expect(computePeriod(M(4), M(4), [work(M(4), h(8), h(16))]).totals.para).toBe(rsdPara(8000));
  });

  it.each([
    ['od > do', () => computePeriod(M(5), M(4), []), RangeError],
    ['neispravan datum', () => computePeriod('2026-02-30', M(4), []), TypeError],
    ['datum van opsega', () => computePeriod('1999-12-31', M(4), []), TypeError],
    ['mesec 0', () => computeMonth(2026, 0, []), RangeError],
    ['mesec 13', () => computeMonth(2026, 13, []), RangeError],
    ['godina 2100', () => computeMonth(2100, 1, []), TypeError],
    ['nedelja: neispravan datum', () => computeWeek('2026-13-01', []), TypeError],
    ['neispravan unos', () => computeMonth(2026, 3, [{ id: 'x', type: 'rad', date: M(4), start: 5, end: 5 }]), TypeError],
  ])('%s -> greška', (_d, fn, err) => {
    expect(fn).toThrow(err);
  });
});

describe('indexByDate: samo datumi perioda (performanse; rezultat obračuna to ne pokazuje)', () => {
  it('BVA rad tačno na from/to ulazi, dan pre i posle ne', () => {
    const e = [work(M(1), h(8), h(9)), work(M(2), h(8), h(9)), work(M(6), h(8), h(9)), work(M(7), h(8), h(9))];
    expect([...indexByDate(M(2), M(6), e).keys()].sort()).toEqual([M(2), M(6)]);
  });

  it('BVA odsustvo duže od perioda se razlaže samo na presek', () => {
    const idx = indexByDate(M(2), M(4), [annual('2000-01-01', '2099-12-31')]);
    expect([...idx.keys()]).toEqual([M(2), M(3), M(4)]);
  });

  it('EP odsustvo u celosti pre ili posle perioda -> nema ključeva', () => {
    expect(indexByDate(M(9), M(13), [annual(M(2), M(6)), sick(M(16), M(20))]).size).toBe(0);
  });
});
