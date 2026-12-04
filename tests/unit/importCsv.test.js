// T-09: import CSV-a stare aplikacije (REQ-16; D-38 – D-43, TC-17.17).
// Tehnike: UC (fixture u praznu aplikaciju, oracle iz Python-a), EP (format, zaglavlje, cene), BVA (vreme,
// cena 0,99/1/1000000.01, datumi 1999/2100), DT (tip dana × cena, preklapanja), ST (import → ponovni import, otkazivanje).
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import { parsePaycheck, splitCsvLine, findConflicts, HEADER, ImportError, ImportWarning, MAX_LINES } from '../../src/core/importCsv.js';
import { computeDay } from '../../src/core/calc.js';
import { workedSaturdays } from '../../src/core/dashboard.js';
import { formatPara } from '../../src/core/money.js';
import { RuleError } from '../../src/core/rules.js';
import { EntryType } from '../../src/core/entries.js';
import { openDb } from '../../src/storage/db.js';
import { createRepository, RepoError } from '../../src/storage/repo.js';

const FIXTURE = readFileSync(new URL('../fixtures/paycheck-anon.csv', import.meta.url), 'utf8');
const H = HEADER.join(',');
const row = (begin, end, ot = '-', price = '1000', otPrice = '-') => `${begin},${end},${ot},${price},${otPrice},""`;
const csv = (...rows) => [H, ...rows].join('\n');
const WED = '04/03/2026';
const SAT = '07/03/2026';
const at = (d, t) => `${d} ${t}`;
const withIds = (drafts) => drafts.map((d, k) => ({ id: `d${k}`, type: d.type, date: d.date, start: d.start, end: d.end, prices: d.prices }));
const one = (...rows) => parsePaycheck(csv(...rows));

describe('TC-16.1 UC paycheck-anon.csv u praznu aplikaciju (oracle: Python, nezavisno)', () => {
  const r = parsePaycheck(FIXTURE);

  it('prihvaćeno: 164 unosa, 153 dana, 11 dana sa dva unosa', () => {
    expect(r.ok).toBe(true);
    expect(r.drafts).toHaveLength(164);
    const perDay = new Map();
    for (const d of r.drafts) perDay.set(d.date, (perDay.get(d.date) ?? 0) + 1);
    expect(perDay.size).toBe(153);
    expect([...perDay.values()].filter((n) => n === 2)).toHaveLength(11);
  });

  it('pregled: 1.208h 15min, prekovremeno 15h 45min, zarada 1.160.500,00, 4 upozorenja, period 02.02. – 31.08.2026', () => {
    expect(r.summary).toEqual({
      entries: 164, from: '2026-02-02', to: '2026-08-31', workMinutes: 1208 * 60 + 15, overtimeMinutes: 15 * 60 + 45,
      para: 116050000, incomplete: false, missingPriceDays: 0, warnings: 4,
    });
    expect(formatPara(r.summary.para)).toBe('1.160.500,00');
  });

  it('AC-16.8 upozorenja u redovima 35, 46, 78 i 90 (cena 0.13 -> 0)', () => {
    expect(r.warnings.map((w) => w.line)).toEqual([35, 46, 78, 90]);
    expect(r.warnings.every((w) => w.code === ImportWarning.PRICE_BELOW_ONE && w.value === '0.13')).toBe(true);
  });

  it('TC-17.17 UC subote do 29.11.2026: 10 (nedelja 21.06. se ne broji)', () => {
    expect(workedSaturdays(withIds(r.drafts), '2026-11-29')).toBe(10);
    expect(r.drafts.some((d) => d.date === '2026-06-21')).toBe(true);
  });

  it('TC-16.4 EP CRLF i UTF-8 BOM -> isti rezultat', () => {
    const crlf = parsePaycheck(`\uFEFF${FIXTURE.replace(/\n/g, '\r\n')}`);
    expect(crlf.ok).toBe(true);
    expect(crlf.summary).toEqual(r.summary);
    expect(crlf.drafts).toEqual(r.drafts);
  });

  it('TC-16.5 EP fajl bez podnožja -> prihvaćeno, isti rezultat', () => {
    const noFooter = FIXTURE.slice(0, FIXTURE.indexOf('\n\nTotal'));
    expect(parsePaycheck(noFooter).summary).toEqual(r.summary);
  });
});

describe('format fajla (AC-16.1 – AC-16.3)', () => {
  it.each([
    ['TC-16.2 jedan razmak u „- RSD“', H.replace('cost -  RSD', 'cost - RSD')],
    ['TC-16.2 kolone drugim redom', [HEADER[1], HEADER[0], ...HEADER.slice(2)].join(',')],
    ['TC-16.2 kolona manje', HEADER.slice(0, 5).join(',')],
    ['EP kolona više', `${H},Extra`],
    ['EP mala slova', H.toLowerCase()],
  ])('%s -> HEADER, red 1', (_d, header) => {
    expect(parsePaycheck(`${header}\n${row(at(WED, '07:00'), at(WED, '15:00'))}`))
      .toEqual({ ok: false, errors: [{ line: 1, code: ImportError.HEADER }], warnings: [] });
  });

  it('EP zaglavlje pod navodnicima je isto zaglavlje', () => {
    expect(parsePaycheck(`${HEADER.map((x) => `"${x}"`).join(',')}\n${row(at(WED, '07:00'), at(WED, '15:00'))}`).ok).toBe(true);
  });

  it.each([
    ['TC-16.3 prazan fajl', ''],
    ['TC-16.3 samo razmaci i novi redovi', ' \n\n'],
    ['TC-16.3 samo zaglavlje', H],
    ['TC-16.3 zaglavlje i novi red', `${H}\n`],
    ['zaglavlje + podnožje bez podataka', `${H}\n\nTotal`],
  ])('%s -> „nema unosa“', (_d, text) => {
    expect(parsePaycheck(text)).toMatchObject({ ok: false, errors: [{ code: ImportError.EMPTY }] });
  });

  it('TC-16.25 EP neprazan nepoznat red posle praznog reda -> odbijeno, broj reda', () => {
    expect(parsePaycheck(`${csv(row(at(WED, '07:00'), at(WED, '15:00')))}\n\nnešto`))
      .toMatchObject({ ok: false, errors: [{ line: 4, code: ImportError.AFTER_DATA }] });
  });

  it('EP red podataka posle podnožja -> odbijeno', () => {
    const text = `${FIXTURE}\n${row(at('27/11/2026', '07:00'), at('27/11/2026', '15:00'))}`;
    expect(parsePaycheck(text)).toMatchObject({ ok: false, errors: [{ code: ImportError.AFTER_DATA }] });
  });

  it('EP prazni redovi na kraju fajla su dozvoljeni', () => {
    expect(parsePaycheck(`${FIXTURE}\n\n\n`).ok).toBe(true);
  });

  it.each([
    ['nezatvoren navodnik', `${at(WED, '07:00')},${at(WED, '15:00')},-,1000,-,"abc`],
    ['tekst posle navodnika', `${at(WED, '07:00')},${at(WED, '15:00')},-,1000,-,"a"b`],
    ['navodnik usred polja', `${at(WED, '07:00')},${at(WED, '15:00')},-,10"00,-,""`],
  ])('EP %s -> QUOTE', (_d, line) => {
    expect(one(line)).toMatchObject({ ok: false, errors: [{ line: 2, code: ImportError.QUOTE }] });
  });

  it('EP red sa 5 kolona -> COLUMNS', () => {
    expect(one(`${at(WED, '07:00')},${at(WED, '15:00')},-,1000,-`)).toMatchObject({ ok: false, errors: [{ line: 2, code: ImportError.COLUMNS, count: 5 }] });
  });

  it('EP red sa 7 kolona (zarez u Job bez navodnika) -> COLUMNS', () => {
    expect(one(`${at(WED, '07:00')},${at(WED, '15:00')},-,1000,-,posao,A`)).toMatchObject({ ok: false, errors: [{ line: 2, code: ImportError.COLUMNS, count: 7 }] });
  });

  it('EP Job sa zarezom pod navodnicima se ignoriše', () => {
    expect(one(`${at(WED, '07:00')},${at(WED, '15:00')},-,1000,-,"posao, ""A"""`).ok).toBe(true);
  });

  it('BVA više od MAX_LINES redova -> TOO_LARGE', () => {
    expect(parsePaycheck(`${H}\n`.padEnd(H.length + MAX_LINES + 1, '\n')))
      .toEqual({ ok: false, errors: [{ line: null, code: ImportError.TOO_LARGE }], warnings: [] });
  });

  it('splitCsvLine: prazna polja i escape navodnika', () => {
    expect(splitCsvLine('a,,"b""c",""')).toEqual(['a', '', 'b"c', '']);
    expect(splitCsvLine('')).toEqual(['']);
  });
});

describe('datum i vreme (AC-16.4, AC-16.5)', () => {
  it.each([
    ['TC-16.6 ISO datum', '2026-05-07 07:00', ImportError.DATETIME],
    ['TC-16.6 dvocifrena godina', '07/05/26 07:00', ImportError.DATETIME],
    ['TC-16.6 31/02/2026', '31/02/2026 07:00', ImportError.DATETIME],
    ['EP vreme 7:00', '07/05/2026 7:00', ImportError.DATETIME],
    ['EP vreme 24:30', '07/05/2026 24:30', ImportError.DATETIME],
    ['TC-16.24 BVA 31/12/1999', '31/12/1999 07:00', ImportError.DATE_RANGE],
    ['TC-16.24 BVA 01/01/2100', '01/01/2100 07:00', ImportError.DATE_RANGE],
  ])('%s -> odbijeno, broj reda u izveštaju', (_d, begin, code) => {
    const r = one(row(at(WED, '07:00'), at(WED, '15:00')), row(begin, at('07/05/2026', '15:00')));
    expect(r).toMatchObject({ ok: false, errors: [{ line: 3, code, column: HEADER[0] }] });
  });

  it('BVA 01/01/2000 i 31/12/2099 se prihvataju', () => {
    expect(one(row('01/01/2000 07:00', '01/01/2000 15:00'), row('31/12/2099 07:00', '31/12/2099 15:00')).ok).toBe(true);
  });

  it('TC-16.7 BVA Begin = End, Overtime „-“ -> odbijeno (trajanje 0)', () => {
    expect(one(row(at(WED, '07:00'), at(WED, '07:00')))).toMatchObject({ ok: false, errors: [{ code: ImportError.END_NOT_AFTER_BEGIN }] });
  });

  it('EP End pre Begin -> odbijeno', () => {
    expect(one(row(at(WED, '15:00'), at(WED, '07:00')))).toMatchObject({ ok: false, errors: [{ code: ImportError.END_NOT_AFTER_BEGIN }] });
    expect(one(row(at(WED, '15:00'), at(WED, '14:00'), at(WED, '16:00'))))
      .toMatchObject({ ok: false, errors: [{ code: ImportError.END_NOT_AFTER_BEGIN }] });
  });

  it('EP Begin i End različitog datuma -> odbijeno', () => {
    expect(one(row(at(WED, '22:00'), at('05/03/2026', '06:00')))).toMatchObject({ ok: false, errors: [{ code: ImportError.DIFFERENT_DATES }] });
  });

  it('BVA kraj 24:00 istog datuma se prihvata', () => {
    expect(one(row(at(WED, '16:00'), at(WED, '24:00'))).drafts).toMatchObject([{ start: 960, end: 1440 }]);
  });

  describe('TC-16.26 kraj u ponoć zapisan kao sledeći dan 00:00 (D-49)', () => {
    const THU = '05/03/2026';
    it('BVA End = sledeći dan 00:00 -> 24:00 istog dana', () => {
      expect(one(row(at(WED, '16:00'), at(THU, '00:00'))).drafts).toMatchObject([{ date: '2026-03-04', start: 960, end: 1440 }]);
    });

    it('BVA End = sledeći dan 00:01 -> odbijeno (različit datum)', () => {
      expect(one(row(at(WED, '16:00'), at(THU, '00:01')))).toMatchObject({ ok: false, errors: [{ code: ImportError.DIFFERENT_DATES }] });
    });

    it('EP End = dva dana kasnije 00:00 -> odbijeno', () => {
      expect(one(row(at(WED, '16:00'), at('06/03/2026', '00:00')))).toMatchObject({ ok: false, errors: [{ code: ImportError.DIFFERENT_DATES }] });
    });

    it('EP End = prethodni dan 00:00 -> odbijeno', () => {
      expect(one(row(at(WED, '16:00'), at('03/03/2026', '00:00')))).toMatchObject({ ok: false, errors: [{ code: ImportError.DIFFERENT_DATES }] });
    });

    it('BVA Overtime = sledeći dan 00:00 -> prekovremeno do 24:00', () => {
      const r = one(row(at(WED, '14:00'), at(WED, '22:00'), at(THU, '00:00'), '1000', '1500'));
      expect(r.drafts.map((d) => [d.date, d.start, d.end])).toEqual([['2026-03-04', 840, 1320], ['2026-03-04', 1320, 1440]]);
    });

    it('BVA Overtime = sledeći dan 00:01 -> odbijeno (D-03)', () => {
      expect(one(row(at(WED, '14:00'), at(WED, '22:00'), at(THU, '00:01'))))
        .toMatchObject({ ok: false, errors: [{ code: ImportError.OVERTIME_DATE }] });
    });

    it('BVA End = sledeći dan 00:00 i Overtime takođe -> odbijeno (Overtime nije posle End)', () => {
      expect(one(row(at(WED, '16:00'), at(THU, '00:00'), at(THU, '00:00'))))
        .toMatchObject({ ok: false, errors: [{ code: ImportError.OVERTIME_NOT_AFTER_END }] });
    });

    it('EP Begin = sledeći dan 00:00 se ne tumači kao ponoć (Begin je uvek svoj datum)', () => {
      expect(one(row(at(THU, '00:00'), at(THU, '08:00'))).drafts).toMatchObject([{ date: '2026-03-05', start: 0, end: 480 }]);
    });

    it('BVA ponoć na prelazu godine i meseca: 31/12/2026 16:00 – 01/01/2027 00:00', () => {
      expect(one(row('31/12/2026 16:00', '01/01/2027 00:00')).drafts).toMatchObject([{ date: '2026-12-31', end: 1440 }]);
      expect(one(row('28/02/2026 16:00', '01/03/2026 00:00')).drafts).toMatchObject([{ date: '2026-02-28', end: 1440 }]);
    });

    it('BVA 31/12/2099 16:00 – 01/01/2100 00:00 -> odbijeno (datum van opsega, D-35)', () => {
      expect(one(row('31/12/2099 16:00', '01/01/2100 00:00'))).toMatchObject({ ok: false, errors: [{ code: ImportError.DATE_RANGE }] });
    });
  });

  it('TC-16.8 BVA Begin = End = 15:00, Overtime 15:01 -> 1 unos, 1 min', () => {
    const r = one(row(at(WED, '15:00'), at(WED, '15:00'), at(WED, '15:01'), '0', '0'));
    expect(r.drafts).toMatchObject([{ date: '2026-03-04', start: 900, end: 901 }]);
  });

  it('TC-16.9 BVA Overtime = End -> odbijeno', () => {
    expect(one(row(at(WED, '07:00'), at(WED, '15:00'), at(WED, '15:00')))).toMatchObject({ ok: false, errors: [{ code: ImportError.OVERTIME_NOT_AFTER_END }] });
  });

  it('TC-16.10 EP Overtime sledećeg datuma -> odbijeno (D-03)', () => {
    expect(one(row(at(WED, '07:00'), at(WED, '15:00'), at('05/03/2026', '01:00'))))
      .toMatchObject({ ok: false, errors: [{ code: ImportError.OVERTIME_DATE }] });
  });

  it('TC-16.11 EP 07:00–15:00 sa Overtime 16:30 -> 2 unosa (dodir), prekovremeno 1h30', () => {
    const r = one(row(at(WED, '07:00'), at(WED, '15:00'), at(WED, '16:30'), '1000', '1500'));
    expect(r.drafts.map((d) => [d.start, d.end])).toEqual([[420, 900], [900, 990]]);
    expect(computeDay('2026-03-04', withIds(r.drafts))).toMatchObject({ workMinutes: 570, overtimeMinutes: 90 });
  });
});

describe('cene (AC-16.7, AC-16.8; D-40 – D-43)', () => {
  const price = (p, ot = '-') => one(row(at(WED, '07:00'), at(WED, '15:00'), '-', p, ot));

  it.each([
    ['TC-16.12 BVA 0.99 -> 0 + upozorenje', '0.99', 0, 1],
    ['TC-16.12 BVA 1 -> 1,00', '1', 100, 0],
    ['TC-16.12 BVA 0 -> 0, bez upozorenja', '0', 0, 0],
    ['TC-16.12 BVA 0.13 -> 0 + upozorenje', '0.13', 0, 1],
    ['BVA 0.01 -> 0 + upozorenje', '0.01', 0, 1],
    ['BVA 1.00 -> 1,00', '1.00', 100, 0],
    ['TC-16.14 BVA 1000000', '1000000', 100000000, 0],
    ['EP 640.5', '640.5', 64050, 0],
  ])('%s', (_d, p, para, warnings) => {
    const r = price(p);
    expect(r.ok).toBe(true);
    expect(r.drafts[0].prices.regular).toBe(para);
    expect(r.warnings).toHaveLength(warnings);
  });

  it.each([
    ['TC-16.13 -5', '-5'],
    ['TC-16.13 abc', 'abc'],
    ['TC-16.13 prazno', ''],
    ['TC-16.13 640,5 (decimalni zarez)', '"640,5"'],
    ['TC-16.14 BVA 1000000.01', '1000000.01'],
    ['EP 3 decimale', '10.125'],
    ['EP „-“ u koloni Normal hours', '-'],
  ])('%s -> odbijeno', (_d, p) => {
    expect(price(p)).toMatchObject({ ok: false, errors: [{ line: 2, code: ImportError.PRICE, column: HEADER[3] }] });
  });

  it('EP neispravna cena prekovremenog -> odbijeno, kolona Overtime cost', () => {
    expect(price('1000', 'x')).toMatchObject({ ok: false, errors: [{ code: ImportError.PRICE, column: HEADER[4] }] });
  });

  it('EP cena prekovremenog 0.5 -> 0 + upozorenje (D-43 važi za obe kolone)', () => {
    expect(price('1000', '0.5')).toMatchObject({ ok: true, warnings: [{ column: HEADER[4] }] });
  });

  it('AC-16.7 radni dan: redovna = Normal hours, vikend/praznik bez cene, prekovremena „-“ -> bez cene', () => {
    expect(price('1000').drafts[0].prices).toEqual({ regular: 100000, overtime: null, weekend: null });
  });

  it('TC-16.15 DT subota sa cenom 1000 -> vikend/praznik 1000, redovna bez cene, zarada 8.000', () => {
    const r = one(row(at(SAT, '07:00'), at(SAT, '15:00')));
    expect(r.drafts[0].prices).toEqual({ regular: null, overtime: null, weekend: 100000 });
    expect(r.summary.para).toBe(800000);
  });

  it('TC-16.16 DT 11.11.2026 (sreda, praznik) sa cenom 1000 -> vikend/praznik 1000, zarada 8.000', () => {
    const r = one(row('11/11/2026 07:00', '11/11/2026 15:00'));
    expect(r.drafts[0].prices).toMatchObject({ regular: null, weekend: 100000 });
    expect(r.summary.para).toBe(800000);
  });

  it('TC-16.17 DT radni dan sa prekovremenim, Overtime cost 0 -> prekovremeno se plaća 0 (D-42)', () => {
    const r = one(row(at(WED, '07:00'), at(WED, '15:00'), at(WED, '17:00'), '1000', '0'));
    expect(r.drafts[1].prices.overtime).toBe(0);
    expect(r.summary).toMatchObject({ overtimeMinutes: 120, para: 800000, incomplete: false });
  });

  it('DT radni dan sa prekovremenim i Overtime cost „-“ -> dan bez cene (D-30)', () => {
    const r = one(row(at(WED, '07:00'), at(WED, '15:00'), at(WED, '17:00'), '1000', '-'));
    expect(r.summary).toMatchObject({ incomplete: true, missingPriceDays: 1, para: 0 });
  });
});

describe('konflikti i sve ili ništa (AC-16.9, AC-16.10)', () => {
  it('TC-16.18 DT dva reda istog dana koji se preklapaju -> odbijeno, oba broja reda', () => {
    const r = one(row(at(WED, '07:00'), at(WED, '15:00')), row(at(WED, '14:00'), at(WED, '18:00')));
    expect(r).toMatchObject({ ok: false, errors: [{ line: 3, code: RuleError.WORK_OVERLAP, conflictLine: 2 }] });
  });

  it('EP dodir dva reda (15:00 – 15:00) nije preklapanje', () => {
    expect(one(row(at(WED, '07:00'), at(WED, '15:00')), row(at(WED, '15:00'), at(WED, '18:00'))).ok).toBe(true);
  });

  it('TC-16.19 DT red koji se preklapa sa postojećim ručnim unosom -> odbijeno, id postojećeg', () => {
    const existing = [{ id: 'm1', type: EntryType.WORK, date: '2026-03-04', start: 600, end: 660 }];
    expect(parsePaycheck(csv(row(at(WED, '07:00'), at(WED, '15:00'))), existing))
      .toMatchObject({ ok: false, errors: [{ line: 2, code: RuleError.WORK_OVERLAP, conflictId: 'm1' }] });
  });

  it.each([
    ['radni dan', WED],
    ['vikend unutar opsega', SAT],
  ])('TC-16.20 DT red na dan postojećeg godišnjeg (%s) -> odbijeno (D-26)', (_d, date) => {
    const existing = [{ id: 'g', type: EntryType.ANNUAL, from: '2026-03-02', to: '2026-03-13' }];
    expect(parsePaycheck(csv(row(at(date, '07:00'), at(date, '15:00'))), existing))
      .toMatchObject({ ok: false, errors: [{ code: RuleError.WORK_IN_LEAVE, conflictId: 'g' }] });
  });

  it('TC-16.21 ST 179 ispravnih redova + 1 neispravan -> ništa nije uvezeno, jedna greška sa brojem reda', () => {
    const lines = FIXTURE.split('\n');
    lines[100] = lines[100].replace(',1000,', ',abc,');
    const r = parsePaycheck(lines.join('\n'));
    expect(r.ok).toBe(false);
    expect(r.drafts).toBeUndefined();
    expect(r.errors).toEqual([{ line: 101, code: ImportError.PRICE, column: HEADER[3] }]);
  });

  it('AC-16.10 izveštaj navodi svaku grešku, sortirano po redu', () => {
    const r = one(
      row('xx', at(WED, '15:00')),
      row(at(WED, '07:00'), at(WED, '15:00')),
      row(at(WED, '08:00'), at(WED, '09:00')),
      row(at(SAT, '07:00'), at(SAT, '15:00'), '-', '-1'),
    );
    expect(r.errors.map((e) => [e.line, e.code])).toEqual([
      [2, ImportError.DATETIME], [4, RuleError.WORK_OVERLAP], [5, ImportError.PRICE],
    ]);
  });

  it('findConflicts: bez konflikata -> []', () => {
    expect(findConflicts(parsePaycheck(FIXTURE).drafts, [])).toEqual([]);
  });

  it('parsePaycheck: nije tekst -> TypeError', () => {
    expect(() => parsePaycheck(null)).toThrow(TypeError);
  });
});

describe('upis importa u bazu (repo.importEntries, D-39, AC-16.11, AC-16.12)', () => {
  let repo;
  beforeEach(async () => {
    let n = 0;
    repo = createRepository(await openDb(new IDBFactory()), { newId: () => `id${++n}` });
  });

  it('TC-16.1 ST pregled -> potvrda: 164 unosa, cene iz fajla (D-40), bez polja line', async () => {
    const r = parsePaycheck(FIXTURE, await repo.listEntries());
    expect(await repo.importEntries(r.drafts)).toEqual({ ok: true, count: 164 });
    const all = await repo.listEntries();
    expect(all).toHaveLength(164);
    expect(all.every((e) => !('line' in e) && e.prices)).toBe(true);
    expect(all.find((e) => e.date === '2026-06-06').prices).toEqual({ regular: null, overtime: null, weekend: 0 });
  });

  it('TC-16.22 ST ponovni import istog fajla posle uspešnog -> odbijeno, ništa nije dodato', async () => {
    await repo.importEntries(parsePaycheck(FIXTURE).drafts);
    const again = parsePaycheck(FIXTURE, await repo.listEntries());
    expect(again.ok).toBe(false);
    expect(again.errors).toHaveLength(164);
    expect(again.errors.every((e) => e.code === RuleError.WORK_OVERLAP)).toBe(true);
    expect(await repo.listEntries()).toHaveLength(164);
  });

  it('TC-16.23 ST pregled -> Otkaži (importEntries se ne poziva) -> ništa nije uvezeno', async () => {
    parsePaycheck(FIXTURE, await repo.listEntries());
    expect(await repo.listEntries()).toEqual([]);
  });

  it('TC-16.19 ST postojeći podaci se ne menjaju kad je import odbijen', async () => {
    const m = (await repo.saveEntry({ type: EntryType.WORK, date: '2026-05-07', start: 600, end: 660 })).entry;
    expect(parsePaycheck(FIXTURE, await repo.listEntries()).ok).toBe(false);
    expect(await repo.listEntries()).toEqual([m]);
  });

  it('ST ručni unos dodat između pregleda i potvrde -> IMPORT_CONFLICT, ništa nije uvezeno', async () => {
    const preview = parsePaycheck(FIXTURE, await repo.listEntries());
    const m = (await repo.saveEntry({ type: EntryType.WORK, date: '2026-05-07', start: 600, end: 660 })).entry;
    const r = await repo.importEntries(preview.drafts);
    expect(r).toMatchObject({ ok: false, code: RepoError.IMPORT_CONFLICT, errors: [{ line: 76, conflictId: m.id }] });
    expect(await repo.listEntries()).toEqual([m]);
  });

  it('AC-16.12 uvezen unos se menja i briše kao ručni (cene iz fajla ostaju)', async () => {
    await repo.importEntries(one(row(at(WED, '07:00'), at(WED, '15:00'))).drafts);
    const [e] = await repo.listEntries();
    const edited = await repo.saveEntry({ id: e.id, type: EntryType.WORK, date: e.date, start: 480, end: 900 });
    expect(edited).toMatchObject({ ok: true, entry: { prices: { regular: 100000, overtime: null, weekend: null } } });
    expect(await repo.deleteEntry(e.id)).toMatchObject({ ok: true });
  });

  it('EP prazna lista ili unos koji nije rad -> odbijeno / TypeError', async () => {
    expect(await repo.importEntries([])).toMatchObject({ ok: false, code: RepoError.INVALID });
    await expect(repo.importEntries([{ type: EntryType.ANNUAL, from: '2026-03-02', to: '2026-03-03' }])).rejects.toThrow(TypeError);
  });
});
