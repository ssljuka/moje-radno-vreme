// T-04: konflikti unosa (REQ-04, REQ-06; D-13, D-26, D-27, D-29).
// Tehnike: BVA (dodir/preklapanje od 1 min i 1 dan), EP, DT (tip novog × tip postojećeg), ST (izmena).
// Datumi: pon 02.03.2026 – pet 13.03.2026; 07.03. i 08.03. su vikend.
import { describe, it, expect } from 'vitest';
import { validateAgainst, RuleError } from '../../src/core/rules.js';
import { EntryType } from '../../src/core/entries.js';
import { parseTime } from '../../src/core/time.js';

const t = (hhmm) => parseTime(hhmm).minutes;
const work = (id, date, start, end) => ({ id, type: EntryType.WORK, date, start: t(start), end: t(end) });
const annual = (id, from, to) => ({ id, type: EntryType.ANNUAL, from, to });
const sick = (id, from, to) => ({ id, type: EntryType.SICK, from, to });
const D = (day) => `2026-03-${String(day).padStart(2, '0')}`;

describe('REQ-04 preklapanje rada', () => {
  const base = [work('a', D(2), '08:00', '12:00')];

  it.each([
    ['TC-04.1', 'BVA dodir desno', '12:00', '16:00'],
    ['TC-04.3', 'BVA dodir levo', '04:00', '08:00'],
  ])('%s %s %s–%s prihvaćeno', (_id, _d, start, end) => {
    expect(validateAgainst(work('n', D(2), start, end), base)).toEqual({ ok: true, interrupts: [] });
  });

  it.each([
    ['TC-04.2', 'BVA 1 min preklapanja desno', '11:59', '16:00'],
    ['TC-04.4', 'BVA 1 min preklapanja levo', '04:00', '08:01'],
    ['TC-04.5', 'EP unutar', '09:00', '10:00'],
    ['TC-04.6', 'EP obuhvata', '07:00', '13:00'],
    ['TC-04.7', 'EP isti interval', '08:00', '12:00'],
  ])('%s %s %s–%s odbijeno, poruka navodi vreme postojećeg unosa (AC-04.4)', (_id, _d, start, end) => {
    expect(validateAgainst(work('n', D(2), start, end), base)).toEqual({
      ok: false, code: RuleError.WORK_OVERLAP, date: D(2), conflict: { id: 'a', start: t('08:00'), end: t('12:00') },
    });
  });

  it('TC-04.8 EP isti interval drugog datuma prihvaćen', () => {
    expect(validateAgainst(work('n', D(3), '08:00', '12:00'), base).ok).toBe(true);
  });

  it('TC-04.9 ST izmena 08–12 u 08–13 bez drugih unosa: ne poredi se sam sa sobom', () => {
    expect(validateAgainst(work('a', D(2), '08:00', '13:00'), base).ok).toBe(true);
  });

  it('TC-04.10 ST izmena koja uvodi preklapanje sa drugim unosom je odbijena', () => {
    const existing = [...base, work('b', D(2), '13:00', '17:00')];
    expect(validateAgainst(work('a', D(2), '08:00', '14:00'), existing)).toMatchObject({
      ok: false, code: RuleError.WORK_OVERLAP, conflict: { id: 'b' },
    });
  });

  it('više konflikata: prijavljuje se unos sa najranijim početkom', () => {
    const existing = [work('late', D(2), '14:00', '16:00'), work('early', D(2), '06:00', '09:00')];
    expect(validateAgainst(work('n', D(2), '08:00', '15:00'), existing).conflict.id).toBe('early');
  });

  it('TC-08.5 tri unosa jedan do drugog (3 × 3h) su dozvoljena', () => {
    const existing = [work('a', D(2), '06:00', '09:00'), work('b', D(2), '09:00', '12:00')];
    expect(validateAgainst(work('c', D(2), '12:00', '15:00'), existing).ok).toBe(true);
  });
});

describe('REQ-06 rad i odsustvo (D-26: ceo kalendarski opseg je zaključan)', () => {
  it('TC-06.1 DT godišnji 02.–06.03., rad 04.03. odbijen', () => {
    expect(validateAgainst(work('n', D(4), '08:00', '16:00'), [annual('g', D(2), D(6))])).toEqual({
      ok: false, code: RuleError.WORK_IN_LEAVE, date: D(4), conflict: { id: 'g', type: EntryType.ANNUAL, from: D(2), to: D(6) },
    });
  });

  it('TC-06.2 BVA godišnji 02.–08.03., rad u subotu 07.03. odbijen (vikend unutar opsega)', () => {
    expect(validateAgainst(work('n', D(7), '08:00', '12:00'), [annual('g', D(2), D(8))]).code).toBe(RuleError.WORK_IN_LEAVE);
  });

  it('TC-06.3 BVA godišnji 02.–06.03., rad u subotu 07.03. prihvaćen (van opsega)', () => {
    expect(validateAgainst(work('n', D(7), '08:00', '12:00'), [annual('g', D(2), D(6))]).ok).toBe(true);
  });

  it.each([
    [D(2), false, 'prvi dan opsega'],
    [D(6), false, 'poslednji dan opsega'],
    ['2026-03-01', true, 'dan pre opsega'],
  ])('TC-06.4 BVA rad %s (%s) -> ok=%s', (date, ok) => {
    expect(validateAgainst(work('n', date, '08:00', '12:00'), [annual('g', D(2), D(6))]).ok).toBe(ok);
  });

  it('TC-06.5 DT bolovanje 02.–08.03., rad u subotu 07.03. odbijen (isto pravilo za bolovanje)', () => {
    expect(validateAgainst(work('n', D(7), '08:00', '12:00'), [sick('s', D(2), D(8))]).code).toBe(RuleError.WORK_IN_LEAVE);
  });

  it('TC-06.6 DT rad 04.03., bolovanje 02.–06.03. odbijeno, naveden 04.03.', () => {
    expect(validateAgainst(sick('n', D(2), D(6)), [work('w', D(4), '08:00', '16:00')])).toEqual({
      ok: false, code: RuleError.LEAVE_HAS_WORK, date: D(4), conflict: { id: 'w', date: D(4), start: 480, end: 960 },
    });
  });

  it('AC-06.7 više dana sa radom: navodi se prvi datum', () => {
    const existing = [work('w5', D(5), '08:00', '16:00'), work('w3', D(3), '08:00', '16:00')];
    expect(validateAgainst(annual('n', D(2), D(6)), existing)).toMatchObject({ date: D(3), conflict: { id: 'w3' } });
  });

  it('TC-06.19 DT godišnji 02.–13.03. + rad 16.03., bolovanje 12.–16.03.: odbijeno zbog rada, bez prekida', () => {
    const existing = [annual('g', D(2), D(13)), work('w', D(16), '08:00', '16:00')];
    expect(validateAgainst(sick('n', D(12), D(16)), existing)).toMatchObject({ ok: false, code: RuleError.LEAVE_HAS_WORK, date: D(16) });
  });

  it('TC-06.22 ST izmena odsustva tako da obuhvati rad je odbijena', () => {
    const existing = [annual('g', D(2), D(4)), work('w', D(6), '08:00', '16:00')];
    expect(validateAgainst(annual('g', D(2), D(6)), existing)).toMatchObject({ ok: false, code: RuleError.LEAVE_HAS_WORK, date: D(6) });
  });
});

describe('REQ-06 odsustvo i odsustvo', () => {
  it('TC-06.7 DT godišnji 02.–06. + godišnji 06.–10. odbijen, naveden 06.03.', () => {
    expect(validateAgainst(annual('n', D(6), D(10)), [annual('g', D(2), D(6))])).toEqual({
      ok: false, code: RuleError.LEAVE_OVERLAP, date: D(6), conflict: { id: 'g', type: EntryType.ANNUAL, from: D(2), to: D(6) },
    });
  });

  it('TC-06.8 BVA godišnji 02.–06. + godišnji 07.–13. prihvaćen (dodir)', () => {
    expect(validateAgainst(annual('n', D(7), D(13)), [annual('g', D(2), D(6))])).toEqual({ ok: true, interrupts: [] });
  });

  it('TC-06.9 DT bolovanje 02.–04. + bolovanje 04.–06. odbijeno', () => {
    expect(validateAgainst(sick('n', D(4), D(6)), [sick('s', D(2), D(4))])).toMatchObject({ code: RuleError.LEAVE_OVERLAP, date: D(4) });
  });

  it('TC-06.10 DT bolovanje 04.–06., godišnji 02.–13. odbijen, naveden 04.03. (D-29)', () => {
    expect(validateAgainst(annual('n', D(2), D(13)), [sick('s', D(4), D(6))])).toMatchObject({
      ok: false, code: RuleError.ANNUAL_OVER_SICK, date: D(4), conflict: { id: 's' },
    });
  });

  it('TC-06.11 DT godišnji 02.–13., bolovanje 04.–06.: dozvoljeno, prijavljuje prekid godišnjeg (D-27)', () => {
    expect(validateAgainst(sick('n', D(4), D(6)), [annual('g', D(2), D(13))])).toEqual({ ok: true, interrupts: ['g'] });
  });

  it('TC-06.18 DT dva godišnja, bolovanje 05.–10. prekida oba', () => {
    const existing = [annual('g1', D(2), D(6)), annual('g2', D(9), D(13))];
    expect(validateAgainst(sick('n', D(5), D(10)), existing)).toEqual({ ok: true, interrupts: ['g1', 'g2'] });
  });

  it('BVA bolovanje koje samo dodiruje godišnji ne prekida ga', () => {
    expect(validateAgainst(sick('n', D(7), D(8)), [annual('g', D(2), D(6))])).toEqual({ ok: true, interrupts: [] });
  });

  it('bolovanje preko godišnjeg i drugog bolovanja: odbijeno zbog bolovanja (prekid se ne prijavljuje)', () => {
    const existing = [annual('g', D(2), D(13)), sick('s', D(10), D(11))];
    expect(validateAgainst(sick('n', D(4), D(10)), existing)).toMatchObject({ ok: false, code: RuleError.LEAVE_OVERLAP, date: D(10) });
  });

  it('godišnji preko godišnjeg (od 09.) i bolovanja (od 04.): prijavljuje se najraniji konflikt', () => {
    const existing = [annual('g', D(9), D(13)), sick('s', D(4), D(5))];
    expect(validateAgainst(annual('n', D(2), D(13)), existing)).toMatchObject({ code: RuleError.ANNUAL_OVER_SICK, date: D(4) });
  });

  it('ST izmena opsega odsustva se ne poredi sama sa sobom', () => {
    expect(validateAgainst(annual('g', D(2), D(10)), [annual('g', D(2), D(6))]).ok).toBe(true);
  });
});

describe('DT: tip novog × tip postojećeg unosa (preklapaju se 04.03.)', () => {
  const existingOf = {
    rad: work('e', D(4), '08:00', '16:00'),
    godisnji: annual('e', D(4), D(4)),
    bolovanje: sick('e', D(4), D(4)),
  };
  const candidateOf = {
    rad: work('n', D(4), '10:00', '12:00'),
    godisnji: annual('n', D(2), D(6)),
    bolovanje: sick('n', D(2), D(6)),
  };

  it.each([
    ['rad', 'rad', RuleError.WORK_OVERLAP],
    ['rad', 'godisnji', RuleError.WORK_IN_LEAVE],
    ['rad', 'bolovanje', RuleError.WORK_IN_LEAVE],
    ['godisnji', 'rad', RuleError.LEAVE_HAS_WORK],
    ['godisnji', 'godisnji', RuleError.LEAVE_OVERLAP],
    ['godisnji', 'bolovanje', RuleError.ANNUAL_OVER_SICK],
    ['bolovanje', 'rad', RuleError.LEAVE_HAS_WORK],
    ['bolovanje', 'godisnji', null], // dozvoljeno: prekid
    ['bolovanje', 'bolovanje', RuleError.LEAVE_OVERLAP],
  ])('novi %s × postojeći %s -> %s', (cand, exist, code) => {
    const r = validateAgainst(candidateOf[cand], [existingOf[exist]]);
    if (code === null) expect(r).toEqual({ ok: true, interrupts: ['e'] });
    else expect(r).toMatchObject({ ok: false, code, date: D(4) });
  });

  it('bez postojećih unosa sve prolazi', () => {
    for (const c of Object.values(candidateOf)) expect(validateAgainst(c, [])).toEqual({ ok: true, interrupts: [] });
  });
});

describe('programske greške (neispravan oblik unosa)', () => {
  it.each([
    [{ id: 'x', type: 'odmor', from: D(2), to: D(3) }, 'nepoznat tip'],
    [{ id: 'x', type: EntryType.ANNUAL, from: D(5), to: D(3) }, 'from > to'],
    [{ id: 'x', type: EntryType.WORK, date: D(2), start: 600, end: 600 }, 'trajanje 0'],
    [{ id: 'x', type: EntryType.WORK, date: '02.03.2026', start: 0, end: 60 }, 'format datuma'],
    [null, 'null'],
  ])('%j (%s) -> TypeError', (entry) => {
    expect(() => validateAgainst(entry, [])).toThrow(TypeError);
  });

  it('neispravan postojeći unos je takođe greška', () => {
    expect(() => validateAgainst(work('n', D(2), '08:00', '09:00'), [{ id: 'bad', type: 'x' }])).toThrow(TypeError);
  });
});
