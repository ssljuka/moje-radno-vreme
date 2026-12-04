// T-08: IndexedDB repozitorijum (REQ-01, REQ-10, REQ-11; D-12, D-27, D-30, D-46, P-04, P-09, P-13).
// Tehnike: ST (tok unos → promena cene → izmena / brisanje), UC (TC-01.8), EP (neispravni nacrti i cene),
// BVA (godina 1999/2000, cena 0, MAX). fake-indexeddb, nova baza za svaki test.
import { describe, it, expect, beforeEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openDb, runTx, request, Store, DB_VERSION } from '../../src/storage/db.js';
import { createRepository, RepoError, defaultId } from '../../src/storage/repo.js';
import { EntryType } from '../../src/core/entries.js';
import { RuleError } from '../../src/core/rules.js';
import { BalanceError } from '../../src/core/dashboard.js';
import { LeaveError, InterruptAction } from '../../src/core/leave.js';
import { computeDay } from '../../src/core/calc.js';
import { MAX_PRICE_PARA, UNITS_PER_PARA } from '../../src/core/money.js';

const h = (hh, mm = 0) => hh * 60 + mm;
const WED = '2026-03-04';
const SAT = '2026-03-07';
const PRICES = { regular: 100000, overtime: 150000, weekend: 180000 };
const NONE = { regular: null, overtime: null, weekend: null };
const workDraft = (date, start, end, extra = {}) => ({ type: EntryType.WORK, date, start, end, ...extra });
const leaveDraft = (type, from, to, extra = {}) => ({ type, from, to, ...extra });
const rsd = (amount) => amount * 100 * UNITS_PER_PARA;

let factory;
let db;
let repo;

beforeEach(async () => {
  factory = new IDBFactory();
  db = await openDb(factory);
  let n = 0;
  repo = createRepository(db, { newId: () => `id${++n}` });
});

const saved = async (draft, opts) => {
  const r = await repo.saveEntry(draft, opts);
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r.entry;
};

describe('db: šema i transakcije', () => {
  it('nova baza ima tri skladišta, verzija 1', () => {
    expect(db.version).toBe(DB_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual([Store.BALANCES, Store.ENTRIES, Store.SETTINGS].sort());
  });

  it('ST podaci ostaju posle zatvaranja i ponovnog otvaranja', async () => {
    await saved(workDraft(WED, h(8), h(16)));
    db.close();
    const again = createRepository(await openDb(factory));
    expect(await again.listEntries()).toHaveLength(1);
  });

  it('openDb bez IndexedDB -> TypeError', () => {
    expect(() => openDb(undefined)).toThrow(TypeError);
  });

  it('runTx: greška posle upisa poništava upis (sve ili ništa)', async () => {
    await expect(runTx(db, [Store.ENTRIES], 'readwrite', async (tx) => {
      await request(tx.objectStore(Store.ENTRIES).put({ id: 'x', type: 'rad' }));
      throw new Error('namerno');
    })).rejects.toThrow('namerno');
    expect(await repo.getEntry('x')).toBeUndefined();
  });

  it('runTx: greška baze (dupli ključ kod add) poništava i prethodni upis', async () => {
    await expect(runTx(db, [Store.ENTRIES], 'readwrite', async (tx) => {
      const s = tx.objectStore(Store.ENTRIES);
      await request(s.add({ id: 'a' }));
      await request(s.add({ id: 'a' }));
    })).rejects.toBeDefined();
    expect(await repo.listEntries()).toEqual([]);
  });
});

describe('cene u Podešavanjima (REQ-01)', () => {
  it('TC-01.9 ST prvo pokretanje -> sve tri cene „nije određeno“ (null, ne 0)', async () => {
    expect(await repo.getPrices()).toEqual(NONE);
  });

  it.each([
    ['BVA −1', { ...PRICES, regular: -1 }],
    ['BVA MAX + 1', { ...PRICES, weekend: MAX_PRICE_PARA + 1 }],
    ['EP decimalno', { ...PRICES, overtime: 1.5 }],
    ['EP string', { ...PRICES, regular: '1000' }],
    ['EP nedostaje ključ', { regular: 100000, overtime: null }],
    ['EP nepoznat ključ', { ...PRICES, bonus: 1 }],
    ['EP null', null],
  ])('%s -> INVALID_PRICE, sačuvano ostaje (AC-01.2)', async (_d, prices) => {
    await repo.setPrices(PRICES);
    expect(await repo.setPrices(prices)).toEqual({ ok: false, code: RepoError.INVALID_PRICE });
    expect(await repo.getPrices()).toEqual(PRICES);
  });

  it('BVA 0 i MAX se prihvataju', async () => {
    const p = { regular: 0, overtime: MAX_PRICE_PARA, weekend: null };
    expect(await repo.setPrices(p)).toMatchObject({ ok: true, prices: p });
    expect(await repo.getPrices()).toEqual(p);
  });

  it('TC-01.8 UC unos A po 1000 -> cena 1200 -> unos B: A zadržava 1000, B ima 1200 (D-12)', async () => {
    await repo.setPrices(PRICES);
    const a = await saved(workDraft(WED, h(8), h(12)));
    await repo.setPrices({ ...PRICES, regular: 120000 });
    const b = await saved(workDraft(WED, h(13), h(15)));
    expect((await repo.getEntry(a.id)).prices.regular).toBe(100000);
    expect((await repo.getEntry(b.id)).prices.regular).toBe(120000);
  });

  it('D-12 snimak: rad pamti tri cene, odsustvo samo redovnu', async () => {
    await repo.setPrices(PRICES);
    expect((await saved(workDraft(WED, h(8), h(9)))).prices).toEqual(PRICES);
    expect((await saved(leaveDraft(EntryType.ANNUAL, '2026-03-09', '2026-03-10'))).prices).toEqual({ regular: 100000 });
  });

  it('EP cene u nacrtu se ignorišu; snimak uvek dolazi iz Podešavanja', async () => {
    await repo.setPrices(PRICES);
    const e = await saved(workDraft(WED, h(8), h(9), { prices: { regular: 1, overtime: 1, weekend: 1 }, extra: 'x' }));
    expect(e).toEqual({ id: e.id, type: EntryType.WORK, date: WED, start: h(8), end: h(9), prices: PRICES });
  });

  it('TC-01.10 ST 2 unosa bez cene -> upis redovne -> Dodeli: obe dobijaju redovnu, ostale i dalje nedostaju', async () => {
    const a = await saved(workDraft(WED, h(8), h(12)));
    const b = await saved(workDraft('2026-03-05', h(8), h(12)));
    expect(await repo.setPrices({ ...NONE, regular: 100000 })).toMatchObject({ ok: true, missing: { regular: 2 } });
    expect(await repo.assignMissingPrices()).toEqual({ ok: true, updated: 2 });
    for (const id of [a.id, b.id]) expect((await repo.getEntry(id)).prices).toEqual({ ...NONE, regular: 100000 });
  });

  it('TC-01.11 ST isto, pa „Ne sada“ -> unosi ostaju bez cene', async () => {
    const a = await saved(workDraft(WED, h(8), h(12)));
    await repo.setPrices({ ...NONE, regular: 100000 });
    expect((await repo.getEntry(a.id)).prices).toEqual(NONE);
  });

  it('TC-01.12 ST unos po 1000 + unos bez cene -> cena 1200 -> Dodeli: prvi 1000, drugi 1200', async () => {
    await repo.setPrices({ ...NONE, regular: 100000 });
    const a = await saved(workDraft(WED, h(8), h(12)));
    await repo.setPrices(NONE);
    const b = await saved(workDraft('2026-03-05', h(8), h(12)));
    expect(await repo.setPrices({ ...NONE, regular: 120000 })).toMatchObject({ missing: { regular: 1 } });
    expect(await repo.assignMissingPrices()).toEqual({ ok: true, updated: 1 });
    expect((await repo.getEntry(a.id)).prices.regular).toBe(100000);
    expect((await repo.getEntry(b.id)).prices.regular).toBe(120000);
  });

  it('TC-01.13 EP Dodeli cenu 0 -> unosi dobijaju 0, zarada 0 (ne „—“)', async () => {
    await saved(workDraft(WED, h(8), h(16)));
    await repo.setPrices({ regular: 0, overtime: 0, weekend: 0 });
    await repo.assignMissingPrices();
    expect(computeDay(WED, await repo.listEntries())).toMatchObject({ units: 0, missingPrice: false });
  });

  it('AC-01.5 broj unosa bez cene: odsustvu se broji samo redovna; null cene se ne prijavljuju', async () => {
    await saved(workDraft(WED, h(8), h(9)));
    await saved(leaveDraft(EntryType.SICK, '2026-03-09', '2026-03-09'));
    expect((await repo.setPrices({ regular: 100000, overtime: 150000, weekend: null })).missing)
      .toEqual({ regular: 2, overtime: 1 });
    await repo.assignMissingPrices();
    const sick = (await repo.listEntries()).find((e) => e.type === EntryType.SICK);
    expect(sick.prices).toEqual({ regular: 100000 });
  });

  it('Dodeli bez ijedne određene cene -> 0 izmenjenih', async () => {
    await saved(workDraft(WED, h(8), h(9)));
    expect(await repo.assignMissingPrices()).toEqual({ ok: true, updated: 0 });
  });
});

describe('izmena unosa (REQ-10)', () => {
  beforeEach(() => repo.setPrices(PRICES));

  it('TC-10.1 ST izmena vremena -> snimljeno, obračun ažuriran', async () => {
    const e = await saved(workDraft(WED, h(8), h(16)));
    await saved({ ...workDraft(WED, h(8), h(18)), id: e.id });
    expect(await repo.listEntries()).toHaveLength(1);
    expect(computeDay(WED, await repo.listEntries())).toMatchObject({ workMinutes: 600, overtimeMinutes: 120 });
  });

  it('TC-10.2 ST izmena posle promene cena -> zarada po starim cenama unosa (AC-10.2)', async () => {
    const e = await saved(workDraft(WED, h(8), h(16)));
    await repo.setPrices({ regular: 200000, overtime: 300000, weekend: 400000 });
    const edited = await saved({ ...workDraft(WED, h(9), h(17)), id: e.id });
    expect(edited.prices).toEqual(PRICES);
    expect(computeDay(WED, await repo.listEntries()).units).toBe(rsd(8000));
  });

  it('TC-10.3 ST izmena datuma sreda -> subota: cena vikend/praznik iz snimka', async () => {
    const e = await saved(workDraft(WED, h(8), h(12)));
    await repo.setPrices({ regular: 1, overtime: 1, weekend: 1 });
    await saved({ ...workDraft(SAT, h(8), h(12)), id: e.id });
    expect(computeDay(SAT, await repo.listEntries()).units).toBe(rsd(4 * 1800));
  });

  it('TC-10.4 ST nevalidna izmena (preklapanje) -> odbijeno, unos nepromenjen (AC-10.3)', async () => {
    const a = await saved(workDraft(WED, h(8), h(12)));
    await saved(workDraft(WED, h(13), h(15)));
    const r = await repo.saveEntry({ ...workDraft(WED, h(11), h(14)), id: a.id });
    expect(r).toMatchObject({ ok: false, code: RuleError.WORK_OVERLAP });
    expect(await repo.getEntry(a.id)).toMatchObject({ start: h(8), end: h(12) });
  });

  it('AC-10.4 / P-04 promena tipa izmenom -> odbijeno', async () => {
    const e = await saved(workDraft(WED, h(8), h(12)));
    expect(await repo.saveEntry({ ...leaveDraft(EntryType.ANNUAL, WED, WED), id: e.id }))
      .toEqual({ ok: false, code: RepoError.TYPE_CHANGE });
  });

  it('EP izmena nepostojećeg id-ja -> NOT_FOUND', async () => {
    expect(await repo.saveEntry({ ...workDraft(WED, h(8), h(12)), id: 'nema' }))
      .toEqual({ ok: false, code: RepoError.NOT_FOUND, id: 'nema' });
  });

  it('ST izmena odsustva zadržava cenu i proverava pravila', async () => {
    const a = await saved(leaveDraft(EntryType.ANNUAL, '2026-03-09', '2026-03-13'));
    await repo.setPrices({ ...PRICES, regular: 1 });
    const edited = await saved({ ...leaveDraft(EntryType.ANNUAL, '2026-03-09', '2026-03-11'), id: a.id });
    expect(edited.prices).toEqual({ regular: 100000 });
    await saved(workDraft('2026-03-12', h(8), h(9))); // dan je sad slobodan
  });
});

describe('nacrt: validacija pre upisa', () => {
  it.each([
    ['EP nepostojeći datum', workDraft('2026-02-30', h(8), h(9)), 'date'],
    ['BVA godina 1999', workDraft('1999-12-31', h(8), h(9)), 'date'],
    ['BVA kraj = početak', workDraft(WED, h(8), h(8)), 'time'],
    ['BVA kraj 24:01', workDraft(WED, h(8), 1441), 'time'],
    ['EP vreme kao tekst', workDraft(WED, '08:00', '09:00'), 'time'],
    ['EP odsustvo samo vikend', leaveDraft(EntryType.ANNUAL, SAT, '2026-03-08'), LeaveError.NO_LEAVE_DAYS],
    ['EP odsustvo od > do', leaveDraft(EntryType.SICK, '2026-03-10', '2026-03-09'), LeaveError.FROM_AFTER_TO],
    ['EP odsustvo nepostojeći datum', leaveDraft(EntryType.SICK, '2026-02-29', '2026-03-02'), 'date'],
    ['EP nepoznat tip', { type: 'odmor', from: WED, to: WED }, 'type'],
    ['EP null', null, 'draft'],
  ])('%s -> INVALID, ništa nije upisano', async (_d, draft, reason) => {
    expect(await repo.saveEntry(draft)).toEqual({ ok: false, code: RepoError.INVALID, reason });
    expect(await repo.listEntries()).toEqual([]);
  });

  it('BVA godina 2000 i 2099 se prihvataju', async () => {
    await saved(workDraft('2000-01-03', h(8), h(9)));
    await saved(workDraft('2099-12-31', h(8), h(9)));
  });

  it('pravila iz T-04: rad u opsegu odsustva -> WORK_IN_LEAVE', async () => {
    await saved(leaveDraft(EntryType.ANNUAL, '2026-03-02', '2026-03-08'));
    expect(await repo.saveEntry(workDraft(SAT, h(8), h(9)))).toMatchObject({ ok: false, code: RuleError.WORK_IN_LEAVE });
  });

  it('D-46 godišnji preko preostalog -> odbijeno, poruka sa preostalim', async () => {
    await repo.setBalance(2026, '3', '0');
    expect(await repo.saveEntry(leaveDraft(EntryType.ANNUAL, '2026-03-02', '2026-03-05')))
      .toEqual({ ok: false, code: BalanceError.NEGATIVE_REMAINING, year: 2026, remaining: 3 });
    await saved(leaveDraft(EntryType.ANNUAL, '2026-03-02', '2026-03-04'));
  });
});

describe('prekid godišnjeg bolovanjem (D-27, P-08, P-09) – atomski', () => {
  const setup = async () => saved(leaveDraft(EntryType.ANNUAL, '2026-03-02', '2026-03-13'));

  it('bez potvrde -> NEEDS_CONFIRMATION sa planom, ništa nije promenjeno', async () => {
    const g = await setup();
    const r = await repo.saveEntry(leaveDraft(EntryType.SICK, '2026-03-04', '2026-03-06'));
    expect(r).toMatchObject({ ok: false, code: RepoError.NEEDS_CONFIRMATION, plan: [{ id: g.id, action: InterruptAction.SHORTEN }] });
    expect(await repo.listEntries()).toEqual([g]);
  });

  it('TC-06.11 sa potvrdom -> bolovanje upisano, godišnji 02.–03.03.', async () => {
    const g = await setup();
    const r = await repo.saveEntry(leaveDraft(EntryType.SICK, '2026-03-04', '2026-03-06'), { confirmInterruption: true });
    expect(r).toMatchObject({ ok: true, interrupted: [{ id: g.id, action: InterruptAction.SHORTEN, newTo: '2026-03-03' }] });
    expect(await repo.getEntry(g.id)).toEqual({ ...g, to: '2026-03-03' });
    expect(await repo.getEntry(r.entry.id)).toMatchObject({ type: EntryType.SICK });
  });

  it('TC-06.12 bolovanje istog dana kad počinje godišnji -> godišnji obrisan', async () => {
    const g = await setup();
    await saved(leaveDraft(EntryType.SICK, '2026-03-02', '2026-03-04'), { confirmInterruption: true });
    expect(await repo.getEntry(g.id)).toBeUndefined();
  });

  it('bolovanje bez preklapanja ne traži potvrdu', async () => {
    await setup();
    await saved(leaveDraft(EntryType.SICK, '2026-03-16', '2026-03-17'));
  });

  it('TC-11.5 ST prekid iz TC-06.11, pa brisanje bolovanja -> godišnji ostaje 02.–03.03. (P-09)', async () => {
    const g = await setup();
    const s = await saved(leaveDraft(EntryType.SICK, '2026-03-04', '2026-03-06'), { confirmInterruption: true });
    expect(await repo.deleteEntry(s.id)).toMatchObject({ ok: true });
    expect(await repo.getEntry(g.id)).toMatchObject({ from: '2026-03-02', to: '2026-03-03' });
  });
});

describe('brisanje (REQ-11)', () => {
  it('TC-11.1 Otkaži = deleteEntry se ne poziva; unos postoji', async () => {
    const e = await saved(workDraft(WED, h(8), h(16)));
    expect(await repo.getEntry(e.id)).toEqual(e);
  });

  it('TC-11.2 Obriši -> unos ne postoji, zbir dana smanjen', async () => {
    const e = await saved(workDraft(WED, h(8), h(16)));
    expect(await repo.deleteEntry(e.id)).toEqual({ ok: true, entry: e });
    expect(computeDay(WED, await repo.listEntries()).workMinutes).toBe(0);
  });

  it('TC-11.3 brisanje jednog od dva unosa istog dana -> prekovremeno preračunato', async () => {
    await saved(workDraft(WED, h(8), h(12)));
    const b = await saved(workDraft(WED, h(13), h(19)));
    expect(computeDay(WED, await repo.listEntries()).overtimeMinutes).toBe(120);
    await repo.deleteEntry(b.id);
    expect(computeDay(WED, await repo.listEntries()).overtimeMinutes).toBe(0);
  });

  it('TC-11.4 brisanje odsustva pon–pet -> svih 5 dana slobodno za novi unos (AC-11.3)', async () => {
    const a = await saved(leaveDraft(EntryType.SICK, '2026-03-02', '2026-03-06'));
    await repo.deleteEntry(a.id);
    for (const d of ['02', '03', '04', '05', '06']) await saved(workDraft(`2026-03-${d}`, h(8), h(9)));
  });

  it('EP brisanje nepostojećeg -> NOT_FOUND', async () => {
    expect(await repo.deleteEntry('nema')).toEqual({ ok: false, code: RepoError.NOT_FOUND, id: 'nema' });
  });
});

describe('početno stanje godišnjeg (REQ-17, P-12, P-13)', () => {
  it('upis i čitanje po godini', async () => {
    expect(await repo.setBalance(2026, '13', '2')).toEqual({ ok: true, year: 2026, total: 13, usedBefore: 2 });
    await repo.setBalance(2027, 20, 0);
    expect(await repo.getBalances()).toEqual({ 2026: { total: 13, usedBefore: 2 }, 2027: { total: 20, usedBefore: 0 } });
  });

  it.each([1999, 2100, 2026.5, '2026'])('BVA/EP godina %j -> INVALID_YEAR', async (year) => {
    expect(await repo.setBalance(year, '13', '0')).toEqual({ ok: false, code: RepoError.INVALID_YEAR });
  });

  it('AC-17.1 neispravan unos -> greška iz parseBalance, ništa nije upisano', async () => {
    expect(await repo.setBalance(2026, '61', '0')).toMatchObject({ ok: false, code: BalanceError.TOTAL_RANGE });
    expect(await repo.getBalances()).toEqual({});
  });

  it('TC-17.11 ST smanjenje ukupnog ispod iskorišćenog -> odbijeno, staro stanje ostaje (AC-17.6)', async () => {
    await repo.setBalance(2026, '13', '0');
    await saved(leaveDraft(EntryType.ANNUAL, '2026-03-02', '2026-03-06'));
    expect(await repo.setBalance(2026, '4', '0')).toMatchObject({ ok: false, code: BalanceError.NEGATIVE_REMAINING, used: 5 });
    expect(await repo.getBalances()).toEqual({ 2026: { total: 13, usedBefore: 0 } });
    expect(await repo.setBalance(2026, '5', '0')).toMatchObject({ ok: true });
  });
});

describe('defaultId (UUID v4)', () => {
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it('EP secure context: koristi randomUUID', () => {
    expect(defaultId({ randomUUID: () => 'iz-randomUUID' })).toBe('iz-randomUUID');
  });

  it('EP bez randomUUID (http na lokalnoj mreži): getRandomValues daje ispravan v4', () => {
    const fake = { getRandomValues: (arr) => arr.fill(0xff) };
    expect(defaultId(fake)).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    const zero = { getRandomValues: (arr) => arr.fill(0) };
    expect(defaultId(zero)).toBe('00000000-0000-4000-8000-000000000000');
  });

  it('EP pravi crypto: format v4 i jedinstvenost (1000 id-jeva)', () => {
    const real = { getRandomValues: (a) => globalThis.crypto.getRandomValues(a) };
    const ids = new Set(Array.from({ length: 1000 }, () => defaultId(real)));
    expect(ids.size).toBe(1000);
    for (const id of ids) expect(id).toMatch(UUID_V4);
    expect(defaultId()).toMatch(UUID_V4);
  });
});
