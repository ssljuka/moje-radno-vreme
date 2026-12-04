// T-08 robusnost: dve kartice (dve veze na istu bazu) i prepunjena memorija (QuotaExceededError).
// Tehnike: ST (versionchange -> zatvaranje -> nadogradnja), EP (istovremeni upisi koji se sukobljavaju),
// error guessing / fault injection (kvota: sinhrona i asinhrona greška, na 1. i 2. upisu).
import { describe, it, expect, beforeEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openDb, DB_NAME } from '../../src/storage/db.js';
import { createRepository } from '../../src/storage/repo.js';
import { EntryType } from '../../src/core/entries.js';
import { RuleError } from '../../src/core/rules.js';
import { BalanceError } from '../../src/core/dashboard.js';

const h = (hh) => hh * 60;
const WED = '2026-03-04';
const work = (start, end, date = WED) => ({ type: EntryType.WORK, date, start, end });
const annual = (from, to) => ({ type: EntryType.ANNUAL, from, to });
const sick = (from, to) => ({ type: EntryType.SICK, from, to });

let factory;
let seq;
const newId = () => `id${++seq}`;

beforeEach(() => {
  factory = new IDBFactory();
  seq = 0;
});

describe('dve kartice: nova verzija baze (versionchange)', () => {
  it('ST otvorena veza se zatvara, nadogradnja iz druge kartice nije blokirana', async () => {
    const tab1 = createRepository(await openDb(factory), { newId });
    await tab1.saveEntry(work(h(8), h(16)));

    // Druga kartica sa novijom verzijom aplikacije (v2)
    const events = [];
    const db2 = await new Promise((resolve, reject) => {
      const req = factory.open(DB_NAME, 2);
      req.onupgradeneeded = () => events.push('upgrade');
      req.onblocked = () => events.push('blocked');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    expect(events).toEqual(['upgrade']);
    expect(db2.version).toBe(2);

    // Podaci su preživeli nadogradnju
    const count = await new Promise((resolve) => {
      const r = db2.transaction('entries').objectStore('entries').count();
      r.onsuccess = () => resolve(r.result);
    });
    expect(count).toBe(1);
  });

  it('ST stara kartica posle zatvaranja: operacija baca InvalidStateError (UI treba da ponudi reload)', async () => {
    const tab1 = createRepository(await openDb(factory), { newId });
    await new Promise((resolve) => {
      factory.open(DB_NAME, 2).onsuccess = (e) => resolve(e.target.result);
    });
    await expect(tab1.listEntries()).rejects.toMatchObject({ name: 'InvalidStateError' });
  });

  it('EP druga kartica koja drži staru verziju i ne zatvara se -> openDb javlja da je baza zauzeta', async () => {
    // Lažna fabrika: open() vraća zahtev koji odmah dobija „blocked“
    const fake = {
      open() {
        const req = {};
        queueMicrotask(() => req.onblocked());
        return req;
      },
    };
    await expect(openDb(fake)).rejects.toThrow(/zauzeta u drugoj kartici/);
  });

  it('EP greška pri otvaranju se prosleđuje', async () => {
    const err = new DOMException('ne može', 'UnknownError');
    const fake = {
      open() {
        const req = { error: err };
        queueMicrotask(() => req.onerror());
        return req;
      },
    };
    await expect(openDb(fake)).rejects.toBe(err);
  });
});

describe('dve kartice: istovremeni upisi (provera i upis u istoj transakciji)', () => {
  const twoTabs = async () => [
    createRepository(await openDb(factory), { newId: () => `a${++seq}` }),
    createRepository(await openDb(factory), { newId: () => `b${++seq}` }),
  ];

  it('EP isti rad u obe kartice istovremeno -> tačno jedan uspeva, drugi WORK_OVERLAP', async () => {
    const [t1, t2] = await twoTabs();
    const results = await Promise.all([t1.saveEntry(work(h(8), h(12))), t2.saveEntry(work(h(10), h(14)))]);
    expect(results.map((r) => r.ok).sort()).toEqual([false, true]);
    expect(results.find((r) => !r.ok)).toMatchObject({ code: RuleError.WORK_OVERLAP });
    expect(await t1.listEntries()).toHaveLength(1);
  });

  it('EP godišnji u obe kartice, preostalo 3 -> drugi se odbija (D-46 važi i pri istovremenom upisu)', async () => {
    const [t1, t2] = await twoTabs();
    await t1.setBalance(2026, '13', '10');
    const results = await Promise.all([
      t1.saveEntry(annual('2026-03-02', '2026-03-04')),
      t2.saveEntry(annual('2026-03-09', '2026-03-11')),
    ]);
    expect(results.map((r) => r.ok)).toEqual([true, false]);
    expect(results[1]).toMatchObject({ code: BalanceError.NEGATIVE_REMAINING, remaining: 0 });
  });

  it('EP bolovanje (prekid) u jednoj i izmena istog godišnjeg u drugoj kartici -> podaci ostaju konzistentni', async () => {
    const [t1, t2] = await twoTabs();
    const g = (await t1.saveEntry(annual('2026-03-02', '2026-03-13'))).entry;
    const [s, edit] = await Promise.all([
      t1.saveEntry(sick('2026-03-04', '2026-03-06'), { confirmInterruption: true }),
      t2.saveEntry({ ...annual('2026-03-02', '2026-03-20'), id: g.id }),
    ]);
    expect(s.ok).toBe(true);
    // Druga transakcija vidi već upisano bolovanje: godišnji preko bolovanja se odbija (D-29)
    expect(edit).toMatchObject({ ok: false, code: RuleError.ANNUAL_OVER_SICK });
    expect((await t2.getEntry(g.id)).to).toBe('2026-03-03');
  });

  it('EP brisanje istog unosa u obe kartice -> jedno uspeva, drugo NOT_FOUND', async () => {
    const [t1, t2] = await twoTabs();
    const e = (await t1.saveEntry(work(h(8), h(12)))).entry;
    const r = await Promise.all([t1.deleteEntry(e.id), t2.deleteEntry(e.id)]);
    expect(r.map((x) => x.ok)).toEqual([true, false]);
  });
});

// Omotač baze koji simulira punu memoriju na N-tom upisu (put/add/delete) u readwrite transakciji.
// async: greška stiže kao abort transakcije (kako to javlja Safari); sync: put odmah baca izuzetak.
function quotaDb(db, { failOnWrite = 1, async = true } = {}) {
  let writes = 0;
  const quota = () => new DOMException('Nema dovoljno prostora', 'QuotaExceededError');
  return {
    transaction(stores, mode) {
      const tx = db.transaction(stores, mode);
      const realStore = tx.objectStore.bind(tx);
      tx.objectStore = (name) => {
        const store = realStore(name);
        return new Proxy(store, {
          get(target, prop) {
            if (prop === 'put' || prop === 'add' || prop === 'delete') {
              return (...args) => {
                writes += 1;
                if (writes !== failOnWrite) return target[prop](...args);
                if (!async) throw quota();
                // Kao u Safari-ju: zahtev je prihvaćen, a transakcija se prekida naknadno (asinhrono)
                const req = target[prop](...args);
                queueMicrotask(() => {
                  Object.defineProperty(tx, 'error', { get: quota });
                  tx.abort();
                });
                return req;
              };
            }
            const v = target[prop];
            return typeof v === 'function' ? v.bind(target) : v;
          },
        });
      };
      return tx;
    },
  };
}

describe('prepunjena memorija (QuotaExceededError)', () => {
  let db;
  let base;

  beforeEach(async () => {
    db = await openDb(factory);
    base = createRepository(db, { newId });
    await base.setPrices({ regular: 100000, overtime: 150000, weekend: 180000 });
  });

  it.each([
    ['async (abort transakcije)', true],
    ['sync (izuzetak iz put)', false],
  ])('%s: novi unos -> greška QuotaExceededError, ništa nije upisano', async (_d, async) => {
    await base.saveEntry(work(h(8), h(12)));
    const before = await base.listEntries();
    const full = createRepository(quotaDb(db, { async }), { newId });
    await expect(full.saveEntry(work(h(13), h(15)))).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(await base.listEntries()).toEqual(before);
  });

  it.each([
    ['async', true],
    ['sync', false],
  ])('%s: prekid godišnjeg, kvota na 2. upisu (skraćenje) -> poništeno i bolovanje i skraćenje', async (_d, async) => {
    const g = (await base.saveEntry(annual('2026-03-02', '2026-03-13'))).entry;
    const full = createRepository(quotaDb(db, { failOnWrite: 2, async }), { newId });
    await expect(full.saveEntry(sick('2026-03-04', '2026-03-06'), { confirmInterruption: true }))
      .rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(await base.listEntries()).toEqual([g]);
  });

  it('„Dodeli“ cene: kvota na 2. od 3 unosa -> nijedan unos nije dobio cenu (sve ili ništa)', async () => {
    await base.setPrices({ regular: null, overtime: null, weekend: null });
    for (const d of ['2026-03-02', '2026-03-03', '2026-03-04']) await base.saveEntry(work(h(8), h(9), d));
    await base.setPrices({ regular: 100000, overtime: null, weekend: null });
    const full = createRepository(quotaDb(db, { failOnWrite: 2 }), { newId });
    await expect(full.assignMissingPrices()).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect((await base.listEntries()).map((e) => e.prices.regular)).toEqual([null, null, null]);
  });

  it('upis cena: kvota -> stare cene ostaju', async () => {
    const full = createRepository(quotaDb(db), { newId });
    await expect(full.setPrices({ regular: 1, overtime: 1, weekend: 1 })).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(await base.getPrices()).toEqual({ regular: 100000, overtime: 150000, weekend: 180000 });
  });

  it('brisanje: kvota -> unos i dalje postoji', async () => {
    const e = (await base.saveEntry(work(h(8), h(12)))).entry;
    const full = createRepository(quotaDb(db), { newId });
    await expect(full.deleteEntry(e.id)).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(await base.getEntry(e.id)).toEqual(e);
  });

  it('posle greške kvote baza i dalje radi (sledeći upis uspeva kad ima mesta)', async () => {
    const full = createRepository(quotaDb(db), { newId });
    await expect(full.saveEntry(work(h(8), h(12)))).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect((await base.saveEntry(work(h(8), h(12)))).ok).toBe(true);
  });
});
