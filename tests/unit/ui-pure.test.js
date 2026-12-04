// T-12 / T-13: čiste UI funkcije (bez DOM-a). Tehnike: BVA (pare 0/1/99/100, ponoć lokalnog vremena), EP (zamena „danas“).
import { describe, it, expect, afterEach } from 'vitest';
import { todayIso } from '../../src/ui/clock.js';
import { paraToInput } from '../../src/ui/settings.js';
import { messageFor, storageErrorMessage } from '../../src/ui/messages.js';
import { parsePrice, PriceError } from '../../src/core/money.js';
import { normalizeTimeText, conflictMessage, interruptionLines, describeEntry } from '../../src/ui/entryForm.js';
import { parseMonth, shiftMonth, entriesOfMonth } from '../../src/ui/home.js';
import { parseRoute } from '../../src/ui/app.js';
import { RuleError } from '../../src/core/rules.js';
import { BalanceError } from '../../src/core/dashboard.js';
import { InterruptAction } from '../../src/core/leave.js';
import { deliverFile, readTextFile, MAX_FILE_BYTES } from '../../src/ui/files.js';
import { importErrorText, importWarningText, backupErrorText } from '../../src/ui/messages.js';
import { ImportError, ImportWarning } from '../../src/core/importCsv.js';
import { BackupError } from '../../src/core/backup.js';

afterEach(() => {
  delete globalThis.__MRV_TODAY__;
});

describe('todayIso (AC-17.11)', () => {
  it('zidni (lokalni) datum, ne UTC: 29.11.2026 23:59 lokalno -> 2026-11-29', () => {
    expect(todayIso(new Date(2026, 10, 29, 23, 59))).toBe('2026-11-29');
    expect(todayIso(new Date(2026, 10, 30, 0, 0))).toBe('2026-11-30');
  });

  it('BVA 31.12. -> 01.01. i prestupni dan', () => {
    expect(todayIso(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
    expect(todayIso(new Date(2028, 1, 29, 12))).toBe('2028-02-29');
  });

  it('EP zamena iz testa ima prednost; neispravna zamena se ignoriše', () => {
    globalThis.__MRV_TODAY__ = '2027-01-01';
    expect(todayIso(new Date(2026, 10, 29))).toBe('2027-01-01');
    globalThis.__MRV_TODAY__ = '01.01.2027';
    expect(todayIso(new Date(2026, 10, 29))).toBe('2026-11-29');
  });
});

describe('paraToInput: prikaz cene u polju bez separatora hiljada (D-33)', () => {
  it.each([
    [null, ''], [0, '0,00'], [1, '0,01'], [99, '0,99'], [100, '1,00'], [125050, '1250,50'], [100000000, '1000000,00'],
  ])('BVA %j para -> „%s“', (para, text) => {
    expect(paraToInput(para)).toBe(text);
  });

  it('round-trip: tekst iz polja se ponovo parsira u iste pare', () => {
    for (const para of [0, 1, 99, 100, 125050, 99999999, 100000000]) expect(parsePrice(paraToInput(para))).toEqual({ ok: true, para });
  });
});

describe('poruke', () => {
  it('svaki kod greške cene ima poruku; nepoznat kod -> opšta poruka', () => {
    for (const code of Object.values(PriceError)) expect(messageFor(code)).not.toBe('Neispravan unos.');
    expect(messageFor('NEPOZNATO')).toBe('Neispravan unos.');
  });

  it('greške baze: puna memorija, druga kartica, ostalo', () => {
    expect(storageErrorMessage({ name: 'QuotaExceededError' })).toMatch(/memorija/i);
    expect(storageErrorMessage({ name: 'InvalidStateError' })).toMatch(/Osveži/);
    expect(storageErrorMessage(new Error('x'))).toMatch(/Pokušaj ponovo/);
    expect(storageErrorMessage(undefined)).toMatch(/Pokušaj ponovo/);
  });
});

// ---- T-13 ----
describe('normalizeTimeText', () => {
  it.each([['0800', '08:00'], ['2400', '24:00'], [' 1630 ', '16:30'], ['08:00', '08:00'], ['800', '800'], ['08000', '08000'], ['8:5', '8:5'], ['', '']])(
    'EP/BVA „%s“ -> „%s“', (input, out) => expect(normalizeTimeText(input)).toBe(out));
});

describe('parseRoute', () => {
  it.each([
    ['', 'home', {}], ['#/', 'home', {}], ['#/mesec/2026-03', 'home', { month: '2026-03' }], ['#/unos', 'entry', {}],
    ['#/izmena/abc-1', 'entry', { id: 'abc-1' }], ['#/izmena/a%20b', 'entry', { id: 'a b' }], ['#/izmena/%E0%A4%A', 'home', {}],
    ['#/podesavanja', 'settings', {}], ['#/nepostoji', 'home', {}], ['#/mesec/2026-3', 'home', {}], ['#/izmena/', 'home', {}],
    ['#/nedelja/2026-03-04', 'home', { view: 'week', date: '2026-03-04' }], ['#/dan/2026-11-11', 'home', { view: 'day', date: '2026-11-11' }],
    ['#/unos/2026-11-12', 'entry', { date: '2026-11-12' }], ['#/dan/2026-3-4', 'home', {}], ['#/nedelja/', 'home', {}],
  ])('„%s“ -> %s %j', (hash, name, params) => {
    expect(parseRoute(hash)).toMatchObject({ name, params });
  });

  it('aktivna stavka menija: izmena pripada „Unos“, mesec pripada „Početna“', () => {
    expect(parseRoute('#/izmena/x').nav).toBe('#/unos');
    expect(parseRoute('#/mesec/2026-03').nav).toBe('#/');
  });
});

describe('mesec na početnoj', () => {
  it.each([['2026-03', { year: 2026, month: 3 }], ['2000-01', { year: 2000, month: 1 }], ['2099-12', { year: 2099, month: 12 }],
    ['1999-12', null], ['2100-01', null], ['2026-00', null], ['2026-13', null], ['26-03', null], [undefined, null]])(
    'BVA parseMonth(%j)', (text, out) => expect(parseMonth(text)).toEqual(out));

  it('BVA shiftMonth preko granice godine', () => {
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
  });

  it('entriesOfMonth: rad u mesecu, odsustvo koje dodiruje mesec; najnoviji prvi', () => {
    const e = [
      { id: 'a', type: 'rad', date: '2026-03-01', start: 480, end: 960 },
      { id: 'b', type: 'rad', date: '2026-03-31', start: 480, end: 600 },
      { id: 'c', type: 'rad', date: '2026-03-31', start: 700, end: 800 },
      { id: 'd', type: 'rad', date: '2026-04-01', start: 480, end: 960 },
      { id: 'g', type: 'godisnji', from: '2026-02-23', to: '2026-03-02' },
      { id: 'h', type: 'bolovanje', from: '2026-04-01', to: '2026-04-02' },
    ];
    expect(entriesOfMonth(e, { year: 2026, month: 3 }).map((x) => x.id)).toEqual(['c', 'b', 'a', 'g']);
  });
});

describe('poruke unosa', () => {
  it('konflikti navode vreme ili prvi datum (AC-04.4, AC-06.7)', () => {
    expect(conflictMessage({ code: RuleError.WORK_OVERLAP, conflict: { start: 480, end: 720 } })).toBe('Preklapa se sa unosom 08:00–12:00 istog dana.');
    expect(conflictMessage({ code: RuleError.LEAVE_OVERLAP, date: '2026-03-06', conflict: { type: 'bolovanje', from: '2026-03-02', to: '2026-03-06' } }))
      .toBe('Opseg se preklapa sa bolovanja 02.03.2026 – 06.03.2026, od 06.03.2026.');
    expect(conflictMessage({ code: BalanceError.NEGATIVE_REMAINING, year: 2026, remaining: 1 })).toBe('Nema dovoljno dana godišnjeg za 2026. Preostalo: 1 dan.');
    expect(conflictMessage({ code: 'NEPOZNATO' })).toBe('Unos nije snimljen.');
  });

  it('plan prekida: skraćenje i brisanje (AC-06.6)', () => {
    expect(interruptionLines([
      { from: '2026-03-02', oldTo: '2026-03-06', action: InterruptAction.SHORTEN, newTo: '2026-03-02', days: 1 },
      { from: '2026-03-09', oldTo: '2026-03-13', action: InterruptAction.DELETE },
    ])).toEqual([
      'Godišnji 02.03.2026 – 06.03.2026 se skraćuje na 02.03.2026 – 02.03.2026 (1 dan).',
      'Godišnji 09.03.2026 – 13.03.2026 se briše.',
    ]);
  });

  it('opis unosa za potvrdu brisanja (AC-11.1)', () => {
    expect(describeEntry({ type: 'rad', date: '2026-03-04', start: 480, end: 1440 })).toBe('Rad, sreda 04.03.2026, 08:00–24:00');
    expect(describeEntry({ type: 'godisnji', from: '2026-11-09', to: '2026-11-13' })).toBe('Godišnji 09.11.2026 – 13.11.2026 (4 dana)');
  });
});

// ---- T-15 ----
function fakeEnv({ share } = {}) {
  const log = [];
  const env = {
    navigator: share ? { canShare: () => true, share } : {},
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL: (u) => log.push(['revoke', u]) },
    setTimeout: (fn) => fn(),
    document: {
      body: { append: () => {} },
      createElement: () => ({ click() { log.push(['click', this.download, this.href]); }, remove() {} }),
    },
  };
  return { env, log };
}

describe('deliverFile (AC-13.2)', () => {
  const file = { name: 'a.csv', type: 'text/csv', data: 'x' };

  it('EP share sheet postoji -> shared, fajl sa imenom i tipom', async () => {
    let got;
    const { env, log } = fakeEnv({ share: async (d) => { got = d.files[0]; } });
    expect(await deliverFile(file, env)).toBe('shared');
    expect([got.name, got.type, await got.text()]).toEqual(['a.csv', 'text/csv', 'x']);
    expect(log).toEqual([]);
  });

  it('EP korisnik zatvori share sheet (AbortError) -> cancelled, bez preuzimanja', async () => {
    const { env, log } = fakeEnv({ share: async () => { throw new DOMException('x', 'AbortError'); } });
    expect(await deliverFile(file, env)).toBe('cancelled');
    expect(log).toEqual([]);
  });

  it('EP share nije dozvoljen -> preuzimanje; link se oslobađa', async () => {
    const { env, log } = fakeEnv({ share: async () => { throw new DOMException('x', 'NotAllowedError'); } });
    expect(await deliverFile(file, env)).toBe('downloaded');
    expect(log).toEqual([['click', 'a.csv', 'blob:x'], ['revoke', 'blob:x']]);
  });

  it('EP nema Web Share API -> preuzimanje', async () => {
    const { env } = fakeEnv();
    expect(await deliverFile(file, env)).toBe('downloaded');
  });
});

describe('readTextFile', () => {
  it('BVA veličina MAX -> čita se; MAX + 1 -> odbijeno pre čitanja; bez fajla', async () => {
    const text = async () => 'ok';
    expect(await readTextFile({ size: MAX_FILE_BYTES, text })).toEqual({ ok: true, text: 'ok' });
    expect(await readTextFile({ size: MAX_FILE_BYTES + 1, text: () => { throw new Error('ne sme da čita'); } })).toEqual({ ok: false, code: 'FILE_TOO_LARGE' });
    expect(await readTextFile(undefined)).toEqual({ ok: false, code: 'FILE_NONE' });
  });
});

describe('poruke importa i backup-a', () => {
  it('import: broj reda i razlog (AC-16.10)', () => {
    expect(importErrorText({ line: 5, code: ImportError.COLUMNS, count: 7 })).toBe('Red 5: Red ima 7 kolona umesto 6.');
    expect(importErrorText({ line: 3, code: RuleError.WORK_OVERLAP, conflictLine: 2 })).toBe('Red 3: Preklapa se sa redom 2.');
    expect(importErrorText({ line: null, code: ImportError.EMPTY })).toBe('Fajl nema nijedan unos.');
    expect(importErrorText({ line: 9, code: 'NEPOZNATO' })).toBe('Red 9: Neispravan red.');
    for (const code of Object.values(ImportError)) expect(importErrorText({ line: 1, code, column: 'x', count: 1 })).not.toBe('Red 1: Neispravan red.');
    expect(importWarningText({ line: 27, code: ImportWarning.PRICE_BELOW_ONE, value: '0.13' })).toBe('Red 27: cena 0.13 je manja od 1,00 i uvezena je kao 0.');
  });

  it('backup: putanja unosa kao redni broj; verzija; nepoznat kod', () => {
    expect(backupErrorText({ code: BackupError.ENTRY, path: 'data.entries[0]' })).toBe('Neispravan unos. (unos br. 1)');
    expect(backupErrorText({ code: BackupError.VERSION, version: 3 })).toBe('Nepoznata verzija backup-a (3). Ažuriraj aplikaciju.');
    expect(backupErrorText({ code: RuleError.WORK_OVERLAP, path: 'data.entries[4]' })).toBe('Unosi u fajlu su u konfliktu. (unos br. 5)');
    for (const code of Object.values(BackupError)) expect(backupErrorText({ code })).not.toBe('Unosi u fajlu su u konfliktu.');
  });
});
