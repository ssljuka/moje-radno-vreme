// K2: mesečni kalendar, logika (REQ-18; D-57 – D-59).
// Tehnike: BVA (oblik meseca, opseg 2000–2099, 8h, juče / danas / sutra), DT (tip dana × unos, cilj dodira),
// EP (prazan mesec, budućnost, pogrešni ulazi), ST (prekid godišnjeg bolovanjem), differential testing (svi meseci).
import { describe, it, expect } from 'vitest';
import { monthCalendar, DayTarget } from '../../src/core/monthCalendar.js';
import { EntryType } from '../../src/core/entries.js';
import { DayType } from '../../src/core/calendar.js';

const NONE = { regular: null, overtime: null, weekend: null };
const TODAY = '2026-03-18'; // sreda
const h = (hh, mm = 0) => hh * 60 + mm;
let seq = 0;
const work = (date, start = h(7), end = h(15)) => ({ id: `w${++seq}`, type: EntryType.WORK, date, start, end, prices: NONE });
const annual = (from, to) => ({ id: `a${++seq}`, type: EntryType.ANNUAL, from, to, prices: { regular: null } });
const sick = (from, to) => ({ id: `s${++seq}`, type: EntryType.SICK, from, to, prices: { regular: null } });
const M = (d) => `2026-03-${String(d).padStart(2, '0')}`;

const grid = (year, month, entries = [], today = TODAY) => monthCalendar(year, month, entries, today);
const days = (g) => g.weeks.flat().filter(Boolean);
const cell = (date, entries = [], today = TODAY) => days(grid(Number(date.slice(0, 4)), Number(date.slice(5, 7)), entries, today))
  .find((c) => c.date === date);
const blanksBefore = (g) => g.weeks[0].filter((c) => c === null).length;

describe('oblik mreže (AC-18.1, AC-18.2)', () => {
  it.each([
    ['TC-18.1 BVA jun 2026 počinje u ponedeljak', 2026, 6, 0, 5, 30],
    ['TC-18.1 BVA mart 2026 počinje u nedelju', 2026, 3, 6, 6, 31],
    ['TC-18.2 BVA februar 2027: 4 puna reda', 2027, 2, 0, 4, 28],
    ['TC-18.2 BVA februar 2028 prestupna', 2028, 2, 1, 5, 29],
    ['TC-18.3 BVA januar 2000', 2000, 1, 5, 6, 31],
    ['TC-18.3 BVA decembar 2099', 2099, 12, 1, 5, 31],
  ])('%s', (_d, y, m, blanks, rows, length) => {
    const g = grid(y, m);
    expect(blanksBefore(g)).toBe(blanks);
    expect(g.weeks).toHaveLength(rows);
    expect(g.weeks.every((w) => w.length === 7)).toBe(true);
    expect(days(g).map((c) => c.day)).toEqual(Array.from({ length }, (_, i) => i + 1));
  });

  it('differential: svih 1200 meseci 2000–2099 prema nezavisnom računu preko Date.UTC', () => {
    for (let y = 2000; y <= 2099; y++) {
      for (let m = 1; m <= 12; m++) {
        const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const blanks = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
        const flat = grid(y, m).weeks.flat();
        expect([flat.length, flat.indexOf(flat.find(Boolean)), flat.filter(Boolean).length], `${y}-${m}`)
          .toEqual([Math.ceil((blanks + length) / 7) * 7, blanks, length]);
      }
    }
  });

  it.each([[1999, 12], [2100, 1], [2026, 0], [2026, 13], [2026.5, 1], ['2026', 1]])('BVA/EP neispravan mesec %s-%s -> RangeError', (y, m) => {
    expect(() => grid(y, m)).toThrow(RangeError);
  });

  it.each([undefined, '', '2026-02-30', 'danas'])('EP neispravan today %j -> TypeError', (t) => {
    expect(() => monthCalendar(2026, 3, [], t)).toThrow(TypeError);
  });
});

describe('rad (AC-18.3, AC-18.4, AC-18.8)', () => {
  it.each([
    ['radni dan', M(4), DayType.WORK, null],
    ['subota', M(7), DayType.WEEKEND, null],
    ['praznik u sredu', '2026-11-11', DayType.HOLIDAY, 'Dan primirja'],
  ])('TC-18.5 DT rad: %s -> obeležen, praznik ima naziv', (_d, date, type, holiday) => {
    expect(cell(date, [work(date)])).toMatchObject({ dayType: type, holiday, work: { minutes: 480, overtimeMinutes: 0 }, leave: null });
  });

  it('AC-18.12 EG dva praznika istog dana (Vaskrs i Praznik rada 2016) -> oba naziva u opisu', () => {
    expect(cell('2016-05-01').holiday).toBe('Vaskrs, Praznik rada');
  });

  it.each([
    ['7:59', [[h(7), h(14, 59)]], 479, 0],
    ['8:00', [[h(7), h(15)]], 480, 0],
    ['8:01', [[h(7), h(15, 1)]], 481, 1],
    ['4:00 + 4:01', [[h(7), h(11)], [h(12), h(16, 1)]], 481, 1],
  ])('TC-18.6 BVA dnevni zbir %s', (_d, shifts, minutes, overtimeMinutes) => {
    expect(cell(M(4), shifts.map(([s, e]) => work(M(4), s, e))).work).toEqual({ minutes, overtimeMinutes });
  });

  it('TC-18.6 DT subota preko 8h ima prekovremeno (D-19)', () => {
    expect(cell(M(7), [work(M(7), h(7), h(17))]).work).toEqual({ minutes: 600, overtimeMinutes: 120 });
  });

  it('unos drugog dana i drugog meseca ne obeležava dan', () => {
    expect(cell(M(4), [work(M(5)), work('2026-04-04')]).work).toBeNull();
  });
});

describe('odsustvo (AC-18.5 – AC-18.7)', () => {
  it('TC-18.7 DT bolovanje čet–uto: čet, pet, pon, uto su dani bolovanja; sub i ned nisu', () => {
    const list = [sick(M(5), M(10))];
    expect([5, 6, 7, 8, 9, 10, 11].map((d) => cell(M(d), list).leave?.type ?? null))
      .toEqual([EntryType.SICK, EntryType.SICK, null, null, EntryType.SICK, EntryType.SICK, null]);
  });

  it('TC-18.8 DT godišnji preko praznika 11.11.2026: praznik bez odsustva, sa nazivom', () => {
    const list = [annual('2026-11-10', '2026-11-12')];
    expect(cell('2026-11-10', list).leave).toMatchObject({ type: EntryType.ANNUAL });
    expect(cell('2026-11-11', list)).toMatchObject({ leave: null, holiday: 'Dan primirja' });
    expect(cell('2026-11-12', list).leave).toMatchObject({ type: EntryType.ANNUAL });
  });

  it('TC-18.9 BVA godišnji juče – sutra: planiran je samo sutrašnji', () => {
    const list = [annual(M(17), M(19))];
    expect([17, 18, 19].map((d) => cell(M(d), list).leave.planned)).toEqual([false, false, true]);
  });

  it('TC-18.10 EP buduće bolovanje nije „planirano“', () => {
    expect(cell(M(25), [sick(M(25), M(25))]).leave).toEqual({ type: EntryType.SICK, planned: false });
  });

  it('odsustvo preko granice meseca obeležava samo dane prikazanog meseca', () => {
    const g = grid(2026, 4, [annual(M(30), '2026-04-02')]);
    expect(days(g).filter((c) => c.leave).map((c) => c.date)).toEqual(['2026-04-01', '2026-04-02']);
  });

  it('TC-18.15 ST godišnji skraćen bolovanjem: od početka bolovanja dani su bolovanje', () => {
    const list = [annual(M(2), M(3)), sick(M(4), M(6))]; // stanje posle prekida (D-27)
    expect([2, 3, 4, 5, 6].map((d) => cell(M(d), list).leave.type))
      .toEqual([EntryType.ANNUAL, EntryType.ANNUAL, EntryType.SICK, EntryType.SICK, EntryType.SICK]);
  });
});

describe('današnji dan i cilj dodira (AC-18.9, AC-18.11)', () => {
  it('TC-18.11 EP današnji dan bez unosa i sa radom', () => {
    expect(cell(TODAY)).toMatchObject({ isToday: true, work: null });
    expect(cell(TODAY, [work(TODAY)])).toMatchObject({ isToday: true, work: { minutes: 480 } });
  });

  it('TC-18.12 EP mesec bez unosa: ništa nije obeleženo, praznici i danas jesu', () => {
    const list = days(grid(2026, 11, [], '2026-11-05'));
    expect(list.some((c) => c.work || c.leave)).toBe(false);
    expect(list.filter((c) => c.holiday).map((c) => c.day)).toEqual([11]);
    expect(list.filter((c) => c.isToday).map((c) => c.day)).toEqual([5]);
    expect(list.every((c) => c.target === DayTarget.NEW)).toBe(true);
  });

  it('danas van prikazanog meseca -> nijedan dan nije „danas“', () => {
    expect(days(grid(2026, 4)).some((c) => c.isToday)).toBe(false);
  });

  it.each([
    ['prazan radni dan', M(4), [], DayTarget.NEW],
    ['prazan vikend', M(7), [], DayTarget.NEW],
    ['dan sa radom', M(4), [work(M(4))], DayTarget.DAY],
    ['dan odsustva', M(5), [sick(M(5), M(10))], DayTarget.DAY],
    ['vikend unutar odsustva', M(7), [sick(M(5), M(10))], DayTarget.DAY],
    ['praznik unutar odsustva', '2026-11-11', [annual('2026-11-10', '2026-11-12')], DayTarget.DAY],
    ['dan posle odsustva', M(11), [sick(M(5), M(10))], DayTarget.NEW],
  ])('TC-18.13 DT %s -> %s', (_d, date, entries, target) => {
    expect(cell(date, entries).target).toBe(target);
  });

  it('ulazni unosi se ne menjaju', () => {
    const list = [work(M(4)), annual(M(9), M(10))];
    const before = JSON.stringify(list);
    grid(2026, 3, list);
    expect(JSON.stringify(list)).toBe(before);
  });
});
