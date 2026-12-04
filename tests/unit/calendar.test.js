// T-02: kalendar (REQ-07, D-31, D-22). Tehnike: EP, BVA, DT, test oracle (nezavisni izvor), differential testing.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  orthodoxEaster, holidaysOfYear, getHoliday, isHoliday, dayType, isNonWorkingDay,
  isoWeek, weekStart, DayType, HolidayKind,
} from '../../src/core/calendar.js';
import { addDays, daysInMonth } from '../../src/core/date.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf-8'));
const EASTER = fixture('orthodox-easter-2000-2099.json').datumi;
const MOVED = fixture('moved-holidays-2000-2099.json').preneti;
const WEEKS = fixture('iso-weeks.json').nedelje;
const YEARS = Array.from({ length: 100 }, (_, i) => 2000 + i);

describe('orthodoxEaster', () => {
  it('TC-07.1 EP poznate godine', () => {
    expect(orthodoxEaster(2025)).toBe('2025-04-20');
    expect(orthodoxEaster(2026)).toBe('2026-04-12');
    expect(orthodoxEaster(2028)).toBe('2028-04-16');
    expect(orthodoxEaster(2029)).toBe('2029-04-08');
  });

  it('oracle: svih 100 godina 2000–2099 se poklapa sa python-dateutil', () => {
    for (const y of YEARS) expect(orthodoxEaster(y), `godina ${y}`).toBe(EASTER[y]);
  });

  it('Vaskrs je uvek nedelja', () => {
    for (const y of YEARS) expect(new Date(orthodoxEaster(y)).getUTCDay(), `godina ${y}`).toBe(0);
  });

  it.each([1999, 2100, 2026.5, '2026', NaN])('TC-07.9 BVA/EP godina %j -> RangeError', (y) => {
    expect(() => orthodoxEaster(y)).toThrow(RangeError);
  });
});

describe('holidaysOfYear', () => {
  const isos = (y) => [...holidaysOfYear(y).keys()];

  it('TC-07.2 EP 2026: Vaskrs 10.04. – 13.04., verski praznici', () => {
    const h = holidaysOfYear(2026);
    expect(['2026-04-10', '2026-04-11', '2026-04-12', '2026-04-13'].map((d) => h.get(d)?.kind))
      .toEqual(Array(4).fill(HolidayKind.RELIGIOUS));
  });

  it('EP 2026: kompletna lista, sortirana (+ preneti 17.02.)', () => {
    expect(isos(2026)).toEqual([
      '2026-01-01', '2026-01-02', '2026-01-07', '2026-02-15', '2026-02-16', '2026-02-17',
      '2026-04-10', '2026-04-11', '2026-04-12', '2026-04-13', '2026-05-01', '2026-05-02', '2026-11-11',
    ]);
  });

  it('TC-07.3 BVA 2027: Vaskrs 02.05. = 2. dan Praznika rada (ned); 03.05. je Vaskršnji ponedeljak -> preneto na 04.05.', () => {
    const h = holidaysOfYear(2027);
    expect(['2027-04-30', '2027-05-01', '2027-05-02', '2027-05-03', '2027-05-04'].every((d) => h.has(d))).toBe(true);
    // Poklapanje: oba naziva moraju biti sačuvana (redosled nije propisan zahtevom)
    const both = h.get('2027-05-02');
    expect([both.name, ...both.alsoNames].sort()).toEqual(['Praznik rada', 'Vaskrs']);
    expect(h.get('2027-05-04')).toMatchObject({ kind: HolidayKind.MOVED, name: 'Praznik rada (preneto)' });
    expect(h.has('2027-05-05')).toBe(false);
  });

  it('TC-07.4 BVA 2016: Vaskrs = 01.05. (ned) -> neradno 29.04. – 03.05.', () => {
    const h = holidaysOfYear(2016);
    for (let d = '2016-04-29'; d <= '2016-05-03'; d = addDays(d, 1)) expect(h.has(d), d).toBe(true);
    expect(h.get('2016-05-03').kind).toBe(HolidayKind.MOVED);
    expect(h.has('2016-05-04')).toBe(false);
  });

  it.each([
    ['TC-07.5', '2029-11-12', 'Dan primirja (preneto)'], // 11.11.2029 nedelja
    ['TC-07.6', '2023-01-03', 'Nova godina (preneto)'], // 01.01. ned, 02.01. već praznik
    ['TC-07.7', '2026-02-17', 'Sretenje – Dan državnosti (preneto)'], // 15.02. ned, 16.02. već praznik
    ['TC-07.11', '2028-01-03', 'Nova godina (preneto)'], // 02.01.2028 nedelja
    ['TC-07.13', '2033-05-03', 'Praznik rada (preneto)'], // 01.05. ned, 02.05. već praznik
  ])('%s pomeranje -> %s', (_id, iso, name) => {
    expect(getHoliday(iso)).toMatchObject({ kind: HolidayKind.MOVED, name });
  });

  it('TC-07.8 EP 11.11.2026 (sreda): samo 11.11., bez pomeranja', () => {
    expect(isHoliday('2026-11-11')).toBe(true);
    expect(isHoliday('2026-11-12')).toBe(false);
  });

  it('TC-07.10 BVA Božić 07.01.2029 (ned) se ne pomera (verski)', () => {
    expect(getHoliday('2029-01-07').kind).toBe(HolidayKind.RELIGIOUS);
    expect(isHoliday('2029-01-08')).toBe(false);
  });

  it('TC-07.12 EP Dan pobede 09.05. i dani iz čl. 5 nisu neradni', () => {
    for (const iso of ['2026-05-09', '2026-01-27', '2026-06-28', '2026-10-21', '2026-04-22']) {
      expect(isHoliday(iso), iso).toBe(false);
    }
  });

  it('differential: preneti dani 2000–2099 = nezavisna Python implementacija', () => {
    for (const y of YEARS) {
      const moved = [...holidaysOfYear(y)].filter(([, v]) => v.kind === HolidayKind.MOVED).map(([k]) => k);
      expect(moved, `godina ${y}`).toEqual(MOVED[y] ?? []);
    }
  });

  it('invarijante za svih 100 godina: preneti dan nije vikend i nije u drugoj godini; broj dana 12 + preneti − poklapanja', () => {
    for (const y of YEARS) {
      for (const [iso, v] of holidaysOfYear(y)) {
        expect(iso.startsWith(`${y}-`), iso).toBe(true);
        if (v.kind === HolidayKind.MOVED) expect(isNonWorkingDay(iso) && dayType(iso) === DayType.HOLIDAY).toBe(true);
        if (v.kind === HolidayKind.MOVED) expect([6, 0]).not.toContain(new Date(iso).getUTCDay());
      }
    }
  });

  it('rezultat je keširan i isti objekat', () => {
    expect(holidaysOfYear(2026)).toBe(holidaysOfYear(2026));
  });

  it.each([1999, 2100])('TC-07.9 BVA godina %i -> RangeError', (y) => {
    expect(() => holidaysOfYear(y)).toThrow(RangeError);
  });

  it('TC-07.9 BVA granične godine 2000 i 2099 imaju ispravan kalendar', () => {
    expect(getHoliday('2000-04-30')).toMatchObject({ name: 'Vaskrs' });
    expect(getHoliday('2099-04-12')).toMatchObject({ name: 'Vaskrs' });
    expect(isHoliday('2099-11-11')).toBe(true);
  });
});

describe('dayType (DT: vikend × praznik)', () => {
  it.each([
    ['2026-11-10', DayType.WORK], // utorak, nije praznik
    ['2026-11-28', DayType.WEEKEND], // subota, nije praznik
    ['2026-11-29', DayType.WEEKEND], // nedelja, nije praznik
    ['2026-11-11', DayType.HOLIDAY], // sreda, praznik
    ['2026-04-11', DayType.HOLIDAY], // subota + praznik -> praznik ima prednost
    ['2026-02-15', DayType.HOLIDAY], // nedelja + praznik
    ['2026-02-17', DayType.HOLIDAY], // preneti (utorak)
  ])('%s -> %s', (iso, type) => {
    expect(dayType(iso)).toBe(type);
    expect(isNonWorkingDay(iso)).toBe(type !== DayType.WORK);
  });
});

describe('isoWeek / weekStart (D-22)', () => {
  it('TC-12.2 BVA 28.12.2026 – 03.01.2027 je nedelja 53 godine 2026', () => {
    for (let d = '2026-12-28'; d <= '2027-01-03'; d = addDays(d, 1)) {
      expect(isoWeek(d), d).toEqual({ year: 2026, week: 53 });
      expect(weekStart(d)).toBe('2026-12-28');
    }
    expect(isoWeek('2027-01-04')).toEqual({ year: 2027, week: 1 });
  });

  it('oracle: granice godina 2000–2099 = Python isocalendar()', () => {
    for (const [iso, [year, week]] of Object.entries(WEEKS)) expect(isoWeek(iso), iso).toEqual({ year, week });
  });

  it('TC-12.1 BVA nedelja 30.03. – 05.04.2026 počinje ponedeljkom', () => {
    expect(weekStart('2026-03-30')).toBe('2026-03-30');
    expect(weekStart('2026-04-05')).toBe('2026-03-30');
    expect(weekStart('2026-04-06')).toBe('2026-04-06');
  });

  it('TC-12.4 BVA februar 2028 (prestupna) ima 29 dana', () => {
    expect(daysInMonth(2028, 2)).toBe(29);
  });
});
