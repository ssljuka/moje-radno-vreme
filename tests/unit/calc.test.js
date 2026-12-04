// T-06a: obračun dana (REQ-08, REQ-09; D-17, D-18, D-19, D-30, P-01, P-05).
// Tehnike: BVA (479/480/481 min, granica 8h unutar jednog unosa, 0 / null cena), EP (tip dana, tip unosa),
// DT (tip dana × koja cena nedostaje × ima li prekovremenog).
// Cene iz zahteva: redovna 1000, prekovremena 1500, vikend/praznik 1800 RSD (u parama ×100).
import { describe, it, expect } from 'vitest';
import { computeDay, REGULAR_DAY_MINUTES, LEAVE_PERCENT } from '../../src/core/calc.js';
import { EntryType } from '../../src/core/entries.js';
import { DayType } from '../../src/core/calendar.js';
import { unitsToPara, formatPara, UNITS_PER_PARA } from '../../src/core/money.js';

const P = { regular: 100000, overtime: 150000, weekend: 180000 };
const NONE = { regular: null, overtime: null, weekend: null };
const h = (hh, mm = 0) => hh * 60 + mm;
let seq = 0;
const work = (date, start, end, prices = P) => ({ id: `w${++seq}`, type: EntryType.WORK, date, start, end, prices });
const annual = (from, to, regular = P.regular) => ({ id: `a${++seq}`, type: EntryType.ANNUAL, from, to, prices: { regular } });
const sick = (from, to, regular = P.regular) => ({ id: `s${++seq}`, type: EntryType.SICK, from, to, prices: { regular } });

// RSD -> jedinice (1 RSD = 100 para = 600 000 jedinica)
const rsd = (amount) => amount * 100 * UNITS_PER_PARA;
const shown = (units) => formatPara(unitsToPara(units));

const WED = '2026-03-04';
const SAT = '2026-03-07';
const HOLIDAY_WED = '2026-11-11';

describe('computeDay: sati i prekovremeno (REQ-08)', () => {
  it.each([
    ['TC-08.1', 'BVA 7h59m', h(15, 59), 479, 0],
    ['TC-08.2', 'BVA 8h', h(16), 480, 0],
    ['TC-08.3', 'BVA 8h01m', h(16, 1), 480, 1],
  ])('%s %s -> prekovremeno %s/%s', (_id, _d, end, reg, ot) => {
    const d = computeDay(WED, [work(WED, h(8), end)]);
    expect(d).toMatchObject({ workMinutes: reg + ot, regularMinutes: reg, overtimeMinutes: ot });
  });

  it('TC-08.4 EP 08–12 + 13–19 -> 10h, prekovremeno 2h', () => {
    expect(computeDay(WED, [work(WED, h(8), h(12)), work(WED, h(13), h(19))]))
      .toMatchObject({ workMinutes: 600, overtimeMinutes: 120 });
  });

  it('TC-08.5 EP 3 × 3h -> 9h, prekovremeno 1h', () => {
    const e = [work(WED, h(6), h(9)), work(WED, h(10), h(13)), work(WED, h(14), h(17))];
    expect(computeDay(WED, e)).toMatchObject({ workMinutes: 540, overtimeMinutes: 60 });
  });

  it('TC-08.6 EP dan bez unosa -> 0h, prekovremeno 0, zarada 0', () => {
    expect(computeDay(WED, [])).toEqual({
      date: WED, dayType: DayType.WORK, workMinutes: 0, regularMinutes: 0, overtimeMinutes: 0,
      leave: null, units: 0, missingPrice: false,
    });
  });

  it('TC-08.7 BVA promena sata 29.03.2026 (nedelja) 01:00–04:00 -> 3h po zidnom vremenu (P-03)', () => {
    expect(computeDay('2026-03-29', [work('2026-03-29', h(1), h(4))])).toMatchObject({ workMinutes: 180 });
  });

  it('EP unosi drugih dana se ignorišu', () => {
    expect(computeDay(WED, [work('2026-03-05', h(8), h(16))])).toMatchObject({ workMinutes: 0, units: 0 });
  });

  it('BVA 00:00–24:00 -> 24h, prekovremeno 16h', () => {
    expect(computeDay(WED, [work(WED, 0, 1440)])).toMatchObject({ workMinutes: 1440, overtimeMinutes: 960 });
  });

  it('AC-08.4 / P-05 dan odsustva nema minute rada ni prekovremeno, a prikazuje 8h odsustva', () => {
    expect(computeDay(WED, [annual('2026-03-02', '2026-03-06')])).toMatchObject({
      workMinutes: 0, overtimeMinutes: 0, leave: { type: EntryType.ANNUAL, minutes: 480 },
    });
  });
});

describe('computeDay: zarada (REQ-09)', () => {
  it('TC-09.1 EP sreda 08–16 -> 8.000', () => {
    expect(computeDay(WED, [work(WED, h(8), h(16))]).units).toBe(rsd(8000));
  });

  it('TC-09.2 EP sreda 08–12 + 13–19 -> 8h×1000 + 2h×1500 = 11.000', () => {
    expect(computeDay(WED, [work(WED, h(8), h(12)), work(WED, h(13), h(19))]).units).toBe(rsd(11000));
  });

  it('TC-09.3 EP subota 08–18 -> 10h×1800 = 18.000, prekovremeno 2h prikazano (D-19)', () => {
    expect(computeDay(SAT, [work(SAT, h(8), h(18))]))
      .toMatchObject({ dayType: DayType.WEEKEND, units: rsd(18000), overtimeMinutes: 120 });
  });

  it('TC-09.4 EP praznik 11.11.2026 (sreda) 08–16 -> 8h×1800 = 14.400', () => {
    expect(computeDay(HOLIDAY_WED, [work(HOLIDAY_WED, h(8), h(16))]))
      .toMatchObject({ dayType: DayType.HOLIDAY, units: rsd(14400) });
  });

  it('EP nedelja i preneti praznik (16.02.2026, ponedeljak) koriste cenu vikend/praznik', () => {
    expect(computeDay('2026-03-08', [work('2026-03-08', h(8), h(9))]).units).toBe(rsd(1800));
    expect(computeDay('2026-02-16', [work('2026-02-16', h(8), h(9))]).units).toBe(rsd(1800));
  });

  it('TC-09.5 EP 1 dan godišnjeg -> 8.000', () => {
    expect(computeDay(WED, [annual(WED, WED)]).units).toBe(rsd(8000));
  });

  it('TC-09.6 EP 1 dan bolovanja -> 5.200', () => {
    expect(computeDay(WED, [sick(WED, WED)]).units).toBe(rsd(5200));
  });

  it('D-17 procenti su fiksni: godišnji 100, bolovanje 65', () => {
    expect(LEAVE_PERCENT).toEqual({ [EntryType.ANNUAL]: 100, [EntryType.SICK]: 65 });
    expect(REGULAR_DAY_MINUTES).toBe(480);
  });

  it('TC-09.7 BVA bolovanje 1 dan, cena 999,99 -> tačno 5199,948; dan prikazuje 5.199,95', () => {
    const d = computeDay(WED, [sick(WED, WED, 99999)]);
    expect(d.units).toBe(480 * 99999 * 65); // = 5199,948 RSD × 600 000
    expect(d.units * 1000 / (100 * UNITS_PER_PARA)).toBe(5199948);
    expect(shown(d.units)).toBe('5.199,95');
  });

  it('TC-09.8 BVA sreda 08:00–08:01, cena 1000 -> tačno 16,666…; dan 16,67', () => {
    const d = computeDay(WED, [work(WED, h(8), h(8, 1))]);
    expect(d.units).toBe(10_000_000);
    expect(shown(d.units)).toBe('16,67');
  });

  it('TC-09.9 BVA sve cene 0 -> zarada 0 (nije „—“, AC-09.5)', () => {
    const zero = { regular: 0, overtime: 0, weekend: 0 };
    expect(computeDay(WED, [work(WED, h(8), h(18), zero)])).toMatchObject({ units: 0, missingPrice: false });
    expect(computeDay(SAT, [work(SAT, h(8), h(18), zero)])).toMatchObject({ units: 0, missingPrice: false });
    expect(computeDay(WED, [sick(WED, WED, 0)])).toMatchObject({ units: 0, missingPrice: false });
  });

  it('TC-09.10 DT A 08–14 (1000/1500), B 15–19 (1200/1800) -> 6h×1000 + 2h×1200 + 2h×1800 = 12.000 (P-01)', () => {
    const a = work(WED, h(8), h(14));
    const b = work(WED, h(15), h(19), { regular: 120000, overtime: 180000, weekend: 200000 });
    expect(computeDay(WED, [a, b]).units).toBe(rsd(12000));
  });

  it('P-01 redosled u listi ne utiče: B pre A daje isti rezultat', () => {
    const a = work(WED, h(8), h(14));
    const b = work(WED, h(15), h(19), { regular: 120000, overtime: 180000, weekend: 200000 });
    expect(computeDay(WED, [b, a])).toEqual(computeDay(WED, [a, b]));
  });

  it('P-01 BVA hronologija po početku: raniji unos skuplji -> skuplji minuti su redovni', () => {
    // 06–12 po 2000/3000, 13–16 po 1000/1500: 6h×2000 + 2h×1000 + 1h×1500
    const early = work(WED, h(6), h(12), { regular: 200000, overtime: 300000, weekend: 0 });
    const late = work(WED, h(13), h(16));
    expect(computeDay(WED, [late, early]).units).toBe(rsd(12000 + 2000 + 1500));
  });

  // Drugi unos ima druge cene (1200/1800), pa se vidi po čijoj ceni se plaća svaki minut (P-01)
  const B_PRICES = { regular: 120000, overtime: 180000, weekend: 200000 };
  it.each([
    ['BVA A = 480 min, B ceo prekovremen', h(8), h(16), h(16), h(17), 480 * 100000 + 60 * 180000],
    ['BVA A = 479 min, granica 8h unutar B (1 redovan + 1 prekovremen)', h(8), h(15, 59), h(16), h(16, 2),
      479 * 100000 + 1 * 120000 + 1 * 180000],
    ['BVA A = 481 min, B ceo prekovremen po ceni B', h(8), h(16, 1), h(17), h(18), 480 * 100000 + 1 * 150000 + 60 * 180000],
  ])('%s', (_d, s1, e1, s2, e2, minutePara) => {
    const d = computeDay(WED, [work(WED, s1, e1), work(WED, s2, e2, B_PRICES)]);
    expect(d.units).toBe(minutePara * 100); // jedinica = minut × para × 100 (AC-09.6)
  });

  it('BVA jedan unos preko granice 8h: 08:00–16:01 = 480 redovnih + 1 prekovremen', () => {
    expect(computeDay(WED, [work(WED, h(8), h(16, 1))]).units).toBe((480 * 100000 + 150000) * 100);
  });

  it('TC-09.11 BVA dan 08:00–15:20 po 1000 -> prikazuje 7.333,33', () => {
    expect(shown(computeDay(WED, [work(WED, h(8), h(15, 20))]).units)).toBe('7.333,33');
  });

  it.each([
    ['TC-09.12', 30, 3_003_000, '5,01'],
    ['TC-09.13', 29, 2_902_900, '4,84'],
  ])('%s BVA %s min po 10,01 -> tačno %s jedinica, prikaz %s', (_id, min, units, text) => {
    const d = computeDay(WED, [work(WED, h(8), h(8) + min, { regular: 1001, overtime: 1001, weekend: 1001 })]);
    expect(d.units).toBe(units);
    expect(shown(d.units)).toBe(text);
  });
});

describe('computeDay: cena nije određena (AC-09.7, D-30) – DT', () => {
  const only = (prices) => ({ ...NONE, ...prices });

  it.each([
    // [opis, datum, od, do, cene, nepotpuno]
    ['TC-09.14 radni dan 10h bez cena', WED, h(8), h(18), NONE, true],
    ['TC-09.15 radni dan 10h, ima redovnu, nema prekovremenu', WED, h(8), h(18), only({ regular: 100000 }), true],
    ['radni dan 8h, ima redovnu, nema prekovremenu i vikend', WED, h(8), h(16), only({ regular: 100000 }), false],
    ['radni dan 10h, nema redovnu, ima prekovremenu', WED, h(8), h(18), only({ overtime: 150000 }), true],
    ['radni dan 10h, ima redovnu i prekovremenu, nema vikend', WED, h(8), h(18), only({ regular: 100000, overtime: 150000 }), false],
    ['TC-09.16 subota, nema prekovremenu, ima vikend', SAT, h(8), h(18), only({ weekend: 180000 }), false],
    ['subota, ima redovnu i prekovremenu, nema vikend', SAT, h(8), h(12), only({ regular: 100000, overtime: 150000 }), true],
    ['praznik, nema vikend', HOLIDAY_WED, h(8), h(12), only({ regular: 100000 }), true],
  ])('%s -> nepotpuno = %s', (_d, date, start, end, prices, incomplete) => {
    const d = computeDay(date, [work(date, start, end, prices)]);
    expect(d.missingPrice).toBe(incomplete);
    if (incomplete) expect(d.units).toBeNull();
    else expect(d.units).toEqual(expect.any(Number));
  });

  it('TC-09.14 sati i prekovremeno se računaju i bez cena', () => {
    expect(computeDay(WED, [work(WED, h(8), h(18), NONE)]))
      .toMatchObject({ workMinutes: 600, overtimeMinutes: 120, units: null, missingPrice: true });
  });

  it('DT jedan od dva unosa bez cene -> ceo dan „—“ (ne delimičan iznos)', () => {
    const d = computeDay(WED, [work(WED, h(8), h(12)), work(WED, h(13), h(15), NONE)]);
    expect(d).toMatchObject({ workMinutes: 360, units: null, missingPrice: true });
  });

  it('DT drugi unos ceo prekovremen: redovna cena mu nije potrebna', () => {
    const d = computeDay(WED, [work(WED, h(8), h(16)), work(WED, h(17), h(18), only({ overtime: 150000 }))]);
    expect(d).toMatchObject({ units: rsd(8000 + 1500), missingPrice: false });
  });

  it('DT unos bez polja prices = nijedna cena nije određena', () => {
    const e = work(WED, h(8), h(9));
    delete e.prices;
    expect(computeDay(WED, [e])).toMatchObject({ units: null, missingPrice: true });
  });

  it('DT odsustvo bez redovne cene -> „—“, 8h odsustva i dalje prikazano', () => {
    expect(computeDay(WED, [sick(WED, WED, null)]))
      .toMatchObject({ leave: { type: EntryType.SICK, minutes: 480 }, units: null, missingPrice: true });
  });
});

describe('computeDay: odsustvo na vikendu i prazniku (D-18)', () => {
  it('EP subota u opsegu godišnjeg -> nije dan odsustva, zarada 0', () => {
    expect(computeDay(SAT, [annual('2026-03-02', '2026-03-13')]))
      .toMatchObject({ leave: null, units: 0, missingPrice: false });
  });

  it('EP praznik 11.11. u opsegu bolovanja -> nije dan odsustva', () => {
    expect(computeDay(HOLIDAY_WED, [sick('2026-11-09', '2026-11-13')])).toMatchObject({ leave: null, units: 0 });
  });

  it('EP vikend u opsegu odsustva bez cene -> nije nepotpuno (nema šta da se plati)', () => {
    expect(computeDay(SAT, [annual('2026-03-02', '2026-03-13', null)])).toMatchObject({ units: 0, missingPrice: false });
  });

  it('BVA prvi i poslednji dan opsega su dani odsustva; dan posle nije', () => {
    const a = annual('2026-03-02', '2026-03-06');
    expect(computeDay('2026-03-02', [a]).leave).not.toBeNull();
    expect(computeDay('2026-03-06', [a]).leave).not.toBeNull();
    expect(computeDay('2026-03-09', [a]).leave).toBeNull();
    expect(computeDay('2026-02-27', [a]).leave).toBeNull();
  });
});

describe('computeDay: neispravan ulaz', () => {
  it('neispravan oblik unosa -> TypeError (programska greška)', () => {
    expect(() => computeDay(WED, [{ id: 'x', type: 'rad', date: WED, start: 600, end: 500 }])).toThrow(TypeError);
  });

  it('nekonzistentni podaci (godišnji i bolovanje istog dana) -> bolovanje ima prednost (D-27), bez duplog iznosa', () => {
    for (const list of [[annual(WED, WED), sick(WED, WED)], [sick(WED, WED), annual(WED, WED)]]) {
      expect(computeDay(WED, list)).toMatchObject({ leave: { type: EntryType.SICK }, units: rsd(5200) });
    }
  });

  it('ne menja ulazne podatke (sortiranje radi nad kopijom)', () => {
    const list = [work(WED, h(13), h(15)), work(WED, h(8), h(12))];
    const snapshot = structuredClone(list);
    computeDay(WED, list);
    expect(list).toEqual(snapshot);
  });
});
