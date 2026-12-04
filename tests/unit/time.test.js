// T-01: vreme smene (REQ-03). Tehnike: BVA (granice 00:00/24:00, trajanje 0/1 min), EP (formati).
import { describe, it, expect } from 'vitest';
import { parseTime, validateShift, formatTime, TimeError, MINUTES_PER_DAY } from '../../src/core/time.js';

describe('parseTime', () => {
  // BVA: granice opsega sati i minuta
  it.each([
    ['00:00', 0],
    ['00:01', 1],
    ['08:00', 480],
    ['23:59', 1439],
    ['24:00', MINUTES_PER_DAY],
  ])('BVA validno %s -> %i min', (input, minutes) => {
    expect(parseTime(input)).toEqual({ ok: true, minutes });
  });

  // BVA: prva vrednost iza granice
  it.each(['24:01', '25:00', '12:60', '99:99'])('BVA van opsega %s -> TIME_RANGE', (input) => {
    expect(parseTime(input)).toEqual({ ok: false, code: TimeError.RANGE });
  });

  // EP: neispravni formati (TC-03.9 i dodatne klase)
  it.each([
    ['8:5', 'bez vodećih nula'],
    ['8:05', 'jednocifren sat'],
    ['ab:cd', 'slova'],
    ['08:00:30', 'sa sekundama (AC-03.3)'],
    ['0800', 'bez dvotačke'],
    ['08.00', 'tačka umesto dvotačke'],
    [' 08:00', 'razmak ispred'],
    ['08:00 ', 'razmak iza'],
    ['', 'prazno'],
    ['٠٨:٠٠', 'ne-ASCII cifre'],
    ['-1:00', 'negativno'],
  ])('EP format %j (%s) -> TIME_FORMAT', (input) => {
    expect(parseTime(input)).toEqual({ ok: false, code: TimeError.FORMAT });
  });

  // EP: pogrešan tip ulaza
  it.each([null, undefined, 480, {}, ['08:00']])('EP tip %j -> TIME_FORMAT', (input) => {
    expect(parseTime(input)).toEqual({ ok: false, code: TimeError.FORMAT });
  });
});

describe('validateShift (REQ-03)', () => {
  it('TC-03.1 BVA 08:00–08:00 odbijeno (trajanje 0)', () => {
    expect(validateShift('08:00', '08:00')).toEqual({ ok: false, code: TimeError.END_NOT_AFTER_START, field: 'end' });
  });

  it('TC-03.2 BVA 08:00–08:01 prihvaćeno, 1 min', () => {
    expect(validateShift('08:00', '08:01')).toEqual({ ok: true, start: 480, end: 481, duration: 1 });
  });

  it('TC-03.3 BVA 08:00–07:59 odbijeno', () => {
    expect(validateShift('08:00', '07:59')).toMatchObject({ ok: false, code: TimeError.END_NOT_AFTER_START });
  });

  it('TC-03.4 BVA 00:00–24:00 prihvaćeno, 24h', () => {
    expect(validateShift('00:00', '24:00')).toEqual({ ok: true, start: 0, end: 1440, duration: 1440 });
  });

  it('TC-03.5 BVA 23:59–24:00 prihvaćeno, 1 min', () => {
    expect(validateShift('23:59', '24:00')).toMatchObject({ ok: true, duration: 1 });
  });

  it('TC-03.6 BVA početak 24:00 odbijen', () => {
    expect(validateShift('24:00', '24:00')).toEqual({ ok: false, code: TimeError.START_IS_24, field: 'start' });
  });

  it.each(['24:01', '25:00'])('TC-03.7 BVA kraj %s odbijen', (end) => {
    expect(validateShift('08:00', end)).toEqual({ ok: false, code: TimeError.RANGE, field: 'end' });
  });

  it('TC-03.8 EP 22:00–02:00 (preko ponoći) odbijeno', () => {
    expect(validateShift('22:00', '02:00')).toMatchObject({ ok: false, code: TimeError.END_NOT_AFTER_START });
  });

  it('BVA kraj 00:00 je uvek odbijen (kraj mora biti ≥ 00:01)', () => {
    expect(validateShift('00:00', '00:00')).toMatchObject({ ok: false, code: TimeError.END_NOT_AFTER_START });
  });

  it.each([
    ['8:5', '16:00', 'start'],
    ['08:00', 'ab:cd', 'end'],
    ['08:00:30', '16:00', 'start'],
  ])('TC-03.9 EP format %s–%s -> greška u polju %s', (start, end, field) => {
    expect(validateShift(start, end)).toEqual({ ok: false, code: TimeError.FORMAT, field });
  });

  it('greška u početku ima prednost nad greškom u kraju', () => {
    expect(validateShift('xx', 'yy')).toMatchObject({ field: 'start' });
  });
});

describe('formatTime', () => {
  it.each([
    [0, '00:00'],
    [65, '01:05'],
    [1439, '23:59'],
    [1440, '24:00'],
  ])('%i -> %s', (minutes, text) => {
    expect(formatTime(minutes)).toBe(text);
  });

  it('round-trip: parseTime(formatTime(x)) = x za svaki minut dana', () => {
    for (let x = 0; x <= MINUTES_PER_DAY; x++) {
      expect(parseTime(formatTime(x)).minutes).toBe(x);
    }
  });

  it.each([-1, 1441, 1.5, NaN, '60', null])('BVA/EP neispravno %j -> RangeError', (input) => {
    expect(() => formatTime(input)).toThrow(RangeError);
  });
});
