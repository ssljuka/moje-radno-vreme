// T-11: backup i restore u JSON (REQ-14).
// Tehnike: UC (round-trip, TC-14.1), EP (nije JSON, pogrešan format/verzija, neispravni podaci), BVA (verzija 0/1/2,
// cena -1/MAX+1, godina 1999/2100, id 100/101 znak), DT (bolovanje × godišnji po redosledu), ST (Otkaži, atomska zamena).
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import { createBackup, serializeBackup, parseBackup, backupFileName, BackupError, BACKUP_FORMAT, BACKUP_VERSION, MAX_BACKUP_CHARS } from '../../src/core/backup.js';
import { parsePaycheck } from '../../src/core/importCsv.js';
import { EntryType } from '../../src/core/entries.js';
import { RuleError } from '../../src/core/rules.js';
import { BalanceError } from '../../src/core/dashboard.js';
import { MAX_PRICE_PARA } from '../../src/core/money.js';
import { openDb } from '../../src/storage/db.js';
import { createRepository } from '../../src/storage/repo.js';

const NOW = '2026-11-29T18:30:00.000Z';
const PRICES = { regular: 100000, overtime: 150000, weekend: 180000 };
const work = (id, date, start = 480, end = 960, prices = PRICES) => ({ id, type: EntryType.WORK, date, start, end, prices });
const annual = (id, from, to) => ({ id, type: EntryType.ANNUAL, from, to, prices: { regular: 100000 } });
const sick = (id, from, to) => ({ id, type: EntryType.SICK, from, to, prices: { regular: 100000 } });
const doc = (data, extra = {}) => ({ format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: NOW, data: { prices: PRICES, balances: [], entries: [], ...data }, ...extra });
const parse = (d) => parseBackup(JSON.stringify(d));

let seq;
const fresh = async () => createRepository(await openDb(new IDBFactory()), { newId: () => `id${++seq}` });
beforeEach(() => {
  seq = 0;
});

async function populated() {
  const repo = await fresh();
  await repo.setPrices(PRICES);
  const fixture = parsePaycheck(readFileSync(new URL('../fixtures/paycheck-anon.csv', import.meta.url), 'utf8'));
  await repo.importEntries(fixture.drafts);
  await repo.setBalance(2026, '13', '2');
  await repo.saveEntry({ type: EntryType.ANNUAL, from: '2026-12-01', to: '2026-12-04' });
  await repo.saveEntry({ type: EntryType.SICK, from: '2026-12-03', to: '2026-12-08' }, { confirmInterruption: true });
  await repo.saveEntry({ type: EntryType.WORK, date: '2026-12-10', start: 480, end: 600 });
  return repo;
}

const sortById = (list) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));

describe('TC-14.1 UC round-trip: backup -> obriši -> restore', () => {
  it('podaci identični originalu (u novu bazu i u istu bazu posle brisanja)', async () => {
    const repo = await populated();
    const original = await repo.exportAll();
    expect(original.entries).toHaveLength(167);
    const text = serializeBackup(createBackup(original, NOW));

    const parsed = parseBackup(text);
    expect(parsed.ok, JSON.stringify(parsed.errors)).toBe(true);
    expect(parsed.summary).toEqual({
      createdAt: NOW, entries: 167, work: 165, annual: 1, sick: 1, from: '2026-02-02', to: '2026-12-10', balanceYears: [2026],
    });

    const other = await fresh();
    expect(await other.replaceAll(parsed.data)).toEqual({ ok: true, entries: 167 });
    const restored = await other.exportAll();
    expect(sortById(restored.entries)).toEqual(sortById(original.entries));
    expect(restored.prices).toEqual(original.prices);
    expect(restored.balances).toEqual(original.balances);

    for (const e of await repo.listEntries()) await repo.deleteEntry(e.id);
    await repo.replaceAll(parsed.data);
    expect(sortById((await repo.exportAll()).entries)).toEqual(sortById(original.entries));
  });

  it('prekid iz backup-a ostaje: godišnji 01.–02.12., bolovanje 03.–08.12.', async () => {
    const parsed = parseBackup(serializeBackup(createBackup(await (await populated()).exportAll(), NOW)));
    const leaves = parsed.data.entries.filter((e) => e.type !== EntryType.WORK).map((e) => [e.type, e.from, e.to]);
    expect(leaves).toEqual([[EntryType.ANNUAL, '2026-12-01', '2026-12-02'], [EntryType.SICK, '2026-12-03', '2026-12-08']]);
  });

  it('serijalizacija je deterministička (isti podaci, drugi redosled -> isti tekst)', () => {
    const a = { entries: [work('b', '2026-03-05'), work('a', '2026-03-04')], prices: PRICES, balances: { 2027: { total: 1, usedBefore: 0 }, 2026: { total: 2, usedBefore: 0 } } };
    const b = { ...a, entries: [...a.entries].reverse() };
    expect(serializeBackup(createBackup(a, NOW))).toBe(serializeBackup(createBackup(b, NOW)));
    expect(createBackup(a, NOW).data.balances.map((x) => x.year)).toEqual([2026, 2027]);
  });

  it('prazna baza: backup sa cenama „nije određeno“ i bez unosa je validan', async () => {
    const parsed = parseBackup(serializeBackup(createBackup(await (await fresh()).exportAll(), NOW)));
    expect(parsed).toMatchObject({ ok: true, data: { entries: [], prices: { regular: null, overtime: null, weekend: null }, balances: {} } });
  });

  it('ime fajla', () => expect(backupFileName(NOW)).toBe('radno-vreme-backup_2026-11-29.json'));
});

describe('TC-14.2 / TC-14.3 format i verzija', () => {
  it.each([
    ['TC-14.2 prazan fajl', '', BackupError.EMPTY],
    ['TC-14.2 samo razmaci', '  \n', BackupError.EMPTY],
    ['TC-14.2 nije JSON', 'Datum;Dan\n01.03.2026;nedelja', BackupError.NOT_JSON],
    ['EP prekinut JSON', '{"format":', BackupError.NOT_JSON],
    ['EP JSON null', 'null', BackupError.FORMAT],
    ['EP JSON niz', '[]', BackupError.FORMAT],
    ['EP JSON broj', '42', BackupError.FORMAT],
    ['EP drugi format', JSON.stringify(doc({}, { format: 'nesto-drugo' })), BackupError.FORMAT],
    ['TC-14.3 BVA verzija 2 (novija)', JSON.stringify(doc({}, { version: 2 })), BackupError.VERSION],
    ['BVA verzija 0', JSON.stringify(doc({}, { version: 0 })), BackupError.VERSION],
    ['EP verzija kao tekst "1"', JSON.stringify(doc({}, { version: '1' })), BackupError.VERSION],
    ['EP bez data', JSON.stringify({ format: BACKUP_FORMAT, version: 1 }), BackupError.FORMAT],
    ['EP entries nije niz', JSON.stringify(doc({ entries: {} })), BackupError.FORMAT],
  ])('%s -> %s', (_d, text, code) => {
    expect(parseBackup(text)).toMatchObject({ ok: false, errors: [{ code }] });
  });

  it('BVA veći od MAX_BACKUP_CHARS -> TOO_LARGE', () => {
    expect(parseBackup(' '.repeat(MAX_BACKUP_CHARS + 1))).toMatchObject({ errors: [{ code: BackupError.TOO_LARGE }] });
  });

  it('EP UTF-8 BOM ispred JSON-a se prihvata', () => {
    expect(parseBackup(`\uFEFF${JSON.stringify(doc({}))}`).ok).toBe(true);
  });

  it('nije tekst -> TypeError', () => expect(() => parseBackup(undefined)).toThrow(TypeError));
});

describe('TC-14.4 neispravni podaci se odbijaju (pravila REQ-01 – REQ-06)', () => {
  it.each([
    ['BVA negativna cena', { ...PRICES, regular: -1 }],
    ['BVA cena MAX + 1', { ...PRICES, overtime: MAX_PRICE_PARA + 1 }],
    ['EP decimalna cena', { ...PRICES, weekend: 10.5 }],
    ['EP cena kao tekst', { ...PRICES, regular: '1000' }],
    ['EP nedostaje cena', { regular: 1, overtime: 1 }],
    ['EP nepoznat ključ', { ...PRICES, bonus: 1 }],
    ['EP cene nisu objekat', null],
  ])('cene: %s -> PRICE', (_d, prices) => {
    expect(parse(doc({ prices }))).toMatchObject({ ok: false, errors: [{ path: 'data.prices', code: BackupError.PRICE }] });
  });

  it('TC-14.4 EP preklapajući unosi rada -> WORK_OVERLAP sa putanjom drugog', () => {
    expect(parse(doc({ entries: [work('a', '2026-03-04', 480, 720), work('b', '2026-03-04', 600, 840)] })))
      .toEqual({ ok: false, errors: [{ path: 'data.entries[1]', code: RuleError.WORK_OVERLAP, date: '2026-03-04', conflictId: 'a' }] });
  });

  it('EP rad u opsegu odsustva (i vikend unutar opsega) -> WORK_IN_LEAVE', () => {
    expect(parse(doc({ entries: [annual('g', '2026-03-02', '2026-03-13'), work('w', '2026-03-07')] })))
      .toMatchObject({ ok: false, errors: [{ code: RuleError.WORK_IN_LEAVE, conflictId: 'g' }] });
  });

  it.each([
    ['godišnji pa bolovanje preko njega', [annual('g', '2026-03-02', '2026-03-13'), sick('s', '2026-03-04', '2026-03-06')], BackupError.INTERRUPT_PENDING],
    ['bolovanje pa godišnji preko njega', [sick('s', '2026-03-04', '2026-03-06'), annual('g', '2026-03-02', '2026-03-13')], RuleError.ANNUAL_OVER_SICK],
  ])('DT %s -> odbijeno (stanje koje aplikacija ne može da napravi)', (_d, entries, code) => {
    expect(parse(doc({ entries }))).toMatchObject({ ok: false, errors: [{ code }] });
  });

  it('EP dva godišnja koja se preklapaju -> LEAVE_OVERLAP', () => {
    expect(parse(doc({ entries: [annual('a', '2026-03-02', '2026-03-06'), annual('b', '2026-03-05', '2026-03-10')] })))
      .toMatchObject({ errors: [{ code: RuleError.LEAVE_OVERLAP }] });
  });

  it.each([
    ['id prazan', { ...work('', '2026-03-04') }, 'id'],
    ['BVA id 101 znak', { ...work('x'.repeat(101), '2026-03-04') }, 'id'],
    ['id broj', { ...work('a', '2026-03-04'), id: 5 }, 'id'],
    ['nepoznat tip', { id: 'a', type: 'odmor', from: '2026-03-02', to: '2026-03-03' }, 'type'],
    ['nepoznato polje', { ...work('a', '2026-03-04'), note: 'x' }, 'keys'],
    ['__proto__ polje', JSON.parse('{"id":"a","type":"rad","date":"2026-03-04","start":480,"end":960,"__proto__":{"x":1}}'), 'keys'],
    ['nepostojeći datum', work('a', '2026-02-30'), 'date'],
    ['BVA godina 1999', work('a', '1999-12-31'), 'date'],
    ['BVA godina 2100', work('a', '2100-01-01'), 'date'],
    ['kraj = početak', work('a', '2026-03-04', 480, 480), 'shape'],
    ['kraj 24:01', work('a', '2026-03-04', 480, 1441), 'shape'],
    ['vreme kao tekst', { ...work('a', '2026-03-04'), start: '08:00' }, 'shape'],
    ['negativna cena unosa', work('a', '2026-03-04', 480, 960, { ...PRICES, regular: -1 }), 'shape'],
    ['odsustvo sa cenom prekovremenog', { ...annual('a', '2026-03-02', '2026-03-03'), prices: { regular: 1, overtime: 1 } }, 'shape'],
    ['odsustvo samo vikend', annual('a', '2026-03-07', '2026-03-08'), 'LEAVE_NO_DAYS'],
    ['odsustvo od > do', annual('a', '2026-03-09', '2026-03-02'), 'LEAVE_FROM_AFTER_TO'],
    ['unos nije objekat', 'rad', 'object'],
  ])('unos: %s -> ENTRY (%s)', (_d, entry, reason) => {
    expect(parse(doc({ entries: [entry] }))).toMatchObject({ ok: false, errors: [{ path: 'data.entries[0]', code: BackupError.ENTRY, reason }] });
  });

  it('BVA id od 100 znakova i unos bez cena se prihvataju', () => {
    const e = work('x'.repeat(100), '2026-03-04');
    delete e.prices;
    expect(parse(doc({ entries: [e] })).ok).toBe(true);
  });

  it('EP dupli id -> DUPLICATE_ID', () => {
    expect(parse(doc({ entries: [work('a', '2026-03-04'), work('a', '2026-03-05')] })))
      .toEqual({ ok: false, errors: [{ path: 'data.entries[1]', code: BackupError.DUPLICATE_ID, id: 'a' }] });
  });

  it.each([
    ['godina 1999', [{ year: 1999, total: 10, usedBefore: 0 }]],
    ['ukupno 61 (P-12)', [{ year: 2026, total: 61, usedBefore: 0 }]],
    ['potrošeno pre > ukupno', [{ year: 2026, total: 5, usedBefore: 6 }]],
    ['decimalno', [{ year: 2026, total: 5.5, usedBefore: 0 }]],
    ['tekst', [{ year: 2026, total: '5', usedBefore: 0 }]],
    ['dupla godina', [{ year: 2026, total: 5, usedBefore: 0 }, { year: 2026, total: 6, usedBefore: 0 }]],
    ['nepoznato polje', [{ year: 2026, total: 5, usedBefore: 0, x: 1 }]],
  ])('početno stanje: %s -> BALANCE', (_d, balances) => {
    expect(parse(doc({ balances }))).toMatchObject({ ok: false, errors: [{ code: BackupError.BALANCE }] });
  });

  it('EP balances nije niz -> FORMAT', () => {
    expect(parse(doc({ balances: {} }))).toMatchObject({ ok: false, errors: [{ path: 'data.balances', code: BackupError.FORMAT }] });
  });

  it('P-13 početno stanje manje od upisanog godišnjeg -> odbijeno', () => {
    expect(parse(doc({ balances: [{ year: 2026, total: 3, usedBefore: 0 }], entries: [annual('g', '2026-03-02', '2026-03-06')] })))
      .toMatchObject({ ok: false, errors: [{ code: BalanceError.NEGATIVE_REMAINING, used: 5 }] });
  });

  it('AC-14.4 P-13 se prijavljuje i uz druge greške', () => {
    const r = parse(doc({ balances: [{ year: 2026, total: 3, usedBefore: 0 }], entries: [annual('g', '2026-03-02', '2026-03-06'), work('w', '2026-02-30')] }));
    expect(r.errors.map((e) => e.code)).toEqual([BackupError.ENTRY, BalanceError.NEGATIVE_REMAINING]);
  });

  it('odbijen unos ne izaziva lanac grešaka: a, b (preklapa a), c (preklapa samo b) -> greška samo za b', () => {
    const r = parse(doc({ entries: [work('a', '2026-03-04', 480, 600), work('b', '2026-03-04', 540, 700), work('c', '2026-03-04', 650, 760)] }));
    expect(r.errors.map((e) => e.path)).toEqual(['data.entries[1]']);
  });

  it('AC-14.4 izveštaj navodi sve greške', () => {
    const r = parse(doc({ prices: null, entries: [work('a', '2026-02-30'), work('b', '2026-03-04'), work('b', '2026-03-05')] }));
    expect(r.errors.map((e) => [e.path, e.code])).toEqual([
      ['data.prices', BackupError.PRICE], ['data.entries[0]', BackupError.ENTRY], ['data.entries[2]', BackupError.DUPLICATE_ID],
    ]);
  });
});

describe('restore u bazi (AC-14.3, AC-14.4, TC-14.5)', () => {
  it('TC-14.5 ST validan fajl -> Otkaži (replaceAll se ne poziva) -> podaci nepromenjeni', async () => {
    const repo = await populated();
    const before = await repo.exportAll();
    expect(parse(doc({ entries: [work('x', '2027-01-04')] })).ok).toBe(true);
    expect(await repo.exportAll()).toEqual(before);
  });

  it('AC-14.3 restore zamenjuje sve: stari unosi, cene i početna stanja nestaju', async () => {
    const repo = await populated();
    const parsed = parse(doc({ prices: { regular: 1, overtime: null, weekend: null }, entries: [work('x', '2027-01-04')] }));
    await repo.replaceAll(parsed.data);
    expect(await repo.exportAll()).toEqual({ entries: [work('x', '2027-01-04')], prices: { regular: 1, overtime: null, weekend: null }, balances: {} });
  });

  it('AC-14.4 greška usred zamene (dupli id) -> poništeno, stari podaci ostaju', async () => {
    const repo = await populated();
    const before = await repo.exportAll();
    await expect(repo.replaceAll({ entries: [work('x', '2027-01-04'), work('x', '2027-01-05')], prices: PRICES, balances: {} }))
      .rejects.toMatchObject({ name: 'ConstraintError' });
    expect(await repo.exportAll()).toEqual(before);
  });

  it('replaceAll: neispravne cene ili unos -> odbijeno pre transakcije', async () => {
    const repo = await populated();
    const before = await repo.exportAll();
    expect(await repo.replaceAll({ entries: [], prices: { regular: -1, overtime: null, weekend: null }, balances: {} }))
      .toMatchObject({ ok: false });
    await expect(repo.replaceAll({ entries: [{ id: 'x', type: 'rad' }], prices: PRICES, balances: {} })).rejects.toThrow(TypeError);
    expect(await repo.exportAll()).toEqual(before);
  });
});
