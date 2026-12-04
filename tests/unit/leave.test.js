// T-05: odsustvo i prekid godišnjeg (REQ-05, D-18, D-27, P-08).
// Tehnike: BVA (od = do, od > do, prvi/poslednji dan, isti početak), EP (vikend, praznik, prelaz godine), DT, ST.
import { describe, it, expect } from 'vitest';
import { leaveDays, validateLeaveRange, planInterruption, LeaveError, InterruptAction } from '../../src/core/leave.js';
import { validateAgainst } from '../../src/core/rules.js';
import { EntryType } from '../../src/core/entries.js';

const annual = (id, from, to) => ({ id, type: EntryType.ANNUAL, from, to });
const sick = (id, from, to) => ({ id, type: EntryType.SICK, from, to });
const M = (day) => `2026-03-${String(day).padStart(2, '0')}`;

describe('leaveDays / validateLeaveRange (REQ-05)', () => {
  it('TC-05.1 BVA od = do = ponedeljak 02.03.2026 -> 1 dan', () => {
    expect(validateLeaveRange(EntryType.ANNUAL, M(2), M(2))).toEqual({ ok: true, days: [M(2)], count: 1 });
  });

  it('TC-05.2 BVA od > do za 1 dan -> odbijeno', () => {
    expect(validateLeaveRange(EntryType.ANNUAL, M(3), M(2))).toEqual({ ok: false, code: LeaveError.FROM_AFTER_TO });
  });

  it('TC-05.3 EP pet 06.03. – pon 09.03. -> 2 dana (vikend preskočen)', () => {
    expect(leaveDays(M(6), M(9))).toEqual([M(6), M(9)]);
  });

  it.each([
    ['TC-05.4', 'BVA od = do = subota', M(7), M(7)],
    ['TC-05.5', 'EP subota – nedelja', M(7), M(8)],
    ['TC-05.7', 'EP samo praznik 11.11.2026', '2026-11-11', '2026-11-11'],
    ['', 'EP praznik + vikend 01.01. – 04.01.2026 (čet–ned)', '2026-01-01', '2026-01-04'],
  ])('%s %s -> odbijeno (0 dana)', (_id, _d, from, to) => {
    expect(validateLeaveRange(EntryType.SICK, from, to)).toEqual({ ok: false, code: LeaveError.NO_LEAVE_DAYS });
  });

  it('TC-05.6 EP pon 09.11. – pet 13.11.2026 sa praznikom 11.11. -> 4 dana', () => {
    expect(leaveDays('2026-11-09', '2026-11-13')).toEqual(['2026-11-09', '2026-11-10', '2026-11-12', '2026-11-13']);
  });

  it('TC-05.8 EP 28.12.2026 – 08.01.2027 -> 8 dana (praznici 1., 2. i 7.1. i vikendi preskočeni)', () => {
    expect(leaveDays('2026-12-28', '2027-01-08')).toEqual([
      '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-08',
    ]);
  });

  it('EP preneti praznik se preskače: 16.02. – 18.02.2026 -> samo 18.02.', () => {
    expect(leaveDays('2026-02-16', '2026-02-18')).toEqual(['2026-02-18']);
  });

  it.each([undefined, '', 'odmor', EntryType.WORK])('TC-05.9 EP tip %j -> odbijeno', (type) => {
    expect(validateLeaveRange(type, M(2), M(6))).toEqual({ ok: false, code: LeaveError.TYPE });
  });

  it('AC-05.6 broj dana za prikaz u formi: pun mesec mart 2026 = 22 radna dana', () => {
    expect(validateLeaveRange(EntryType.ANNUAL, M(1), M(31)).count).toBe(22);
  });
});

describe('planInterruption (D-27, P-08); godišnji 02.–13.03.2026 ako nije drugačije navedeno', () => {
  const G = annual('g', M(2), M(13));

  it('TC-06.11 DT bolovanje 04.–06.: godišnji 02.–03. (2 dana)', () => {
    expect(planInterruption(sick('s', M(4), M(6)), [G])).toEqual([
      { id: 'g', from: M(2), oldTo: M(13), action: InterruptAction.SHORTEN, newTo: M(3), days: 2 },
    ]);
  });

  it('TC-06.12 BVA bolovanje počinje istog dana (02.–04.): godišnji se briše', () => {
    expect(planInterruption(sick('s', M(2), M(4)), [G])).toEqual([
      { id: 'g', from: M(2), oldTo: M(13), action: InterruptAction.DELETE },
    ]);
  });

  it('TC-06.13 BVA bolovanje 03.–05. (dan posle početka): godišnji 02.–02. (1 dan)', () => {
    expect(planInterruption(sick('s', M(3), M(5)), [G])).toMatchObject([{ action: InterruptAction.SHORTEN, newTo: M(2), days: 1 }]);
  });

  it('TC-06.14 BVA bolovanje 13.–16. (poslednji dan godišnjeg): godišnji 02.–12. (9 dana)', () => {
    expect(planInterruption(sick('s', M(13), '2026-03-16'), [G])).toMatchObject([{ action: InterruptAction.SHORTEN, newTo: M(12), days: 9 }]);
  });

  it('TC-06.15 BVA godišnji 27.02. – 13.03., bolovanje 02.–04.: godišnji 27.02. – 01.03. (1 dan, pet 27.02.)', () => {
    expect(planInterruption(sick('s', M(2), M(4)), [annual('g', '2026-02-27', M(13))]))
      .toMatchObject([{ action: InterruptAction.SHORTEN, newTo: M(1), days: 1 }]);
  });

  it('TC-06.16 EP godišnji sub 07.–13., bolovanje 09.–10.: ostaje 07.–08. = 0 dana -> brisanje', () => {
    expect(planInterruption(sick('s', M(9), M(10)), [annual('g', M(7), M(13))])).toMatchObject([{ action: InterruptAction.DELETE }]);
  });

  it('TC-06.17 EP bolovanje počinje pre godišnjeg (27.02. – 03.03.): godišnji se briše', () => {
    expect(planInterruption(sick('s', '2026-02-27', M(3)), [G])).toMatchObject([{ action: InterruptAction.DELETE }]);
  });

  it('TC-06.18 DT dva godišnja, bolovanje 05.–10.: prvi 02.–04. (3 dana), drugi se briše', () => {
    const plan = planInterruption(sick('s', M(5), M(10)), [annual('g2', M(9), M(13)), annual('g1', M(2), M(6))]);
    expect(plan).toEqual([
      { id: 'g1', from: M(2), oldTo: M(6), action: InterruptAction.SHORTEN, newTo: M(4), days: 3 },
      { id: 'g2', from: M(9), oldTo: M(13), action: InterruptAction.DELETE },
    ]);
  });

  it('TC-06.21 ST izmena bolovanja 16.–17. na 11.–17.: godišnji 02.–10. (7 dana)', () => {
    const existing = [G, sick('s', '2026-03-16', '2026-03-17')];
    expect(planInterruption(sick('s', M(11), '2026-03-17'), existing))
      .toMatchObject([{ id: 'g', action: InterruptAction.SHORTEN, newTo: M(10), days: 7 }]);
  });

  it('BVA bolovanje koje dodiruje godišnji (14.–15.) i godišnji posle bolovanja ne menjaju se', () => {
    expect(planInterruption(sick('s', M(14), M(15)), [G])).toEqual([]);
    expect(planInterruption(sick('s', '2026-02-23', '2026-02-27'), [G])).toEqual([]);
  });

  it('godišnji preko granice godine, bolovanje u januaru: kraj 31.12.', () => {
    expect(planInterruption(sick('s', '2027-01-04', '2027-01-05'), [annual('g', '2026-12-28', '2027-01-08')]))
      .toMatchObject([{ action: InterruptAction.SHORTEN, newTo: '2027-01-03', days: 4 }]);
  });

  it('TC-06.20 ST plan ne menja ulazne podatke (Otkaži = ništa nije promenjeno)', () => {
    const existing = [annual('g', M(2), M(13))];
    const snapshot = structuredClone(existing);
    planInterruption(sick('s', M(4), M(6)), existing);
    expect(existing).toEqual(snapshot);
  });

  it('konzistentno sa rules.validateAgainst: plan obuhvata tačno godišnje iz interrupts', () => {
    const existing = [annual('a', M(2), M(4)), annual('b', M(9), M(13)), annual('c', '2026-03-23', '2026-03-27')];
    const s = sick('s', M(3), M(10));
    expect(planInterruption(s, existing).map((p) => p.id)).toEqual(validateAgainst(s, existing).interrupts);
  });

  it('nije bolovanje -> programska greška', () => {
    expect(() => planInterruption(annual('x', M(2), M(3)), [G])).toThrow(TypeError);
  });
});
