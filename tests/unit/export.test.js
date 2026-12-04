// T-10: export CSV i XLSX (REQ-13; D-28, D-30, D-36, D-37) i sopstveni XLSX writer.
// Tehnike: EP (tipovi unosa, prazan period, bez cene), BVA (od = do, granice meseca, prestupna godina,
// kolone Z/AA), DT (dan u odsustvu × tip dana), poznati test vektori (CRC32), strukturna provera ZIP-a.
import { describe, it, expect } from 'vitest';
import { buildExport, toCsv, toXlsx, rowTexts, excelDate, formatHours, exportFileName, ExportError, COLUMNS } from '../../src/core/export.js';
import { crc32, zipStored, escapeXml, columnName, buildXlsx } from '../../src/core/xlsx.js';
import { EntryType } from '../../src/core/entries.js';

const P = { regular: 100000, overtime: 150000, weekend: 180000 };
let seq = 0;
const work = (date, start, end, prices = P) => ({ id: `w${++seq}`, type: EntryType.WORK, date, start, end, prices });
const annual = (from, to) => ({ id: `a${++seq}`, type: EntryType.ANNUAL, from, to, prices: { regular: P.regular } });
const sick = (from, to) => ({ id: `s${++seq}`, type: EntryType.SICK, from, to, prices: { regular: P.regular } });
const h = (hh, mm = 0) => hh * 60 + mm;
const days = (data) => data.rows.filter((r) => r.kind === 'day');
const months = (data) => data.rows.filter((r) => r.kind === 'month');
const decoder = new TextDecoder();

// Čitanje našeg ZIP-a (stored) preko centralnog direktorijuma: { ime: tekst }
function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  expect(dv.getUint32(eocd, true)).toBe(0x06054b50);
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let i = 0; i < count; i++) {
    expect(dv.getUint32(p, true)).toBe(0x02014b50);
    const crc = dv.getUint32(p + 16, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const local = dv.getUint32(p + 42, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    expect(dv.getUint32(local, true)).toBe(0x04034b50);
    const lNameLen = dv.getUint16(local + 26, true);
    const data = bytes.subarray(local + 30 + lNameLen, local + 30 + lNameLen + size);
    expect(crc32(data)).toBe(crc);
    files[name] = decoder.decode(data);
    p += 46 + nameLen;
  }
  return files;
}

describe('xlsx writer: osnovni delovi', () => {
  it('CRC32 poznati vektori: "" -> 0, "123456789" -> CBF43926', () => {
    expect(crc32(new Uint8Array())).toBe(0);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('ZIP: fajlovi se čitaju nazad sa ispravnim CRC-om; izlaz je deterministički', () => {
    const files = [{ name: 'a.txt', data: new TextEncoder().encode('čćšđž') }, { name: 'b/c.xml', data: new Uint8Array() }];
    expect(unzip(zipStored(files))).toEqual({ 'a.txt': 'čćšđž', 'b/c.xml': '' });
    expect(zipStored(files)).toEqual(zipStored(files));
  });

  it.each([[0, 'A'], [25, 'Z'], [26, 'AA'], [51, 'AZ'], [701, 'ZZ'], [702, 'AAA']])('BVA kolona %i -> %s', (i, name) => {
    expect(columnName(i)).toBe(name);
  });

  it('escapeXml: specijalni znakovi i nedozvoljeni kontrolni znakovi', () => {
    expect(escapeXml('a<b>&"c"')).toBe('a&lt;b&gt;&amp;&quot;c&quot;');
    expect(escapeXml('x\u0000y\u0007z\tw\n')).toBe('xyz\tw\n');
  });

  it.each([
    ['tekst bez stringa', { t: 's', v: 5 }],
    ['NaN', { t: 'n', v: NaN }],
    ['Infinity', { t: 'n', v: Infinity }],
    ['nepoznat format', { t: 'n', v: 1, fmt: 'procenat' }],
    ['nepoznat tip', { t: 'b', v: true }],
  ])('EP neispravna ćelija (%s) -> TypeError', (_d, cell) => {
    expect(() => buildXlsx({ columns: [{ header: 'A' }], rows: [[cell]] })).toThrow(TypeError);
  });

  it('EP bez kolona -> TypeError', () => {
    expect(() => buildXlsx({ columns: [], rows: [] })).toThrow(TypeError);
  });

  it('ime lista: nedozvoljeni znakovi uklonjeni, najviše 31 znak', () => {
    const files = unzip(buildXlsx({ sheetName: 'a/b:c*d?[e]'.padEnd(40, 'x'), columns: [{ header: 'A' }], rows: [] }));
    const name = /<sheet name="([^"]*)"/.exec(files['xl/workbook.xml'])[1];
    expect(name).toHaveLength(31);
    expect(name).not.toMatch(/[:\\/?*[\]]/);
  });

  it('sadrži sve delove paketa (Office Open XML)', () => {
    expect(Object.keys(unzip(buildXlsx({ columns: [{ header: 'A' }], rows: [] }))).sort()).toEqual([
      '[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml',
    ]);
  });
});

describe('buildExport: redovi (AC-13.1a – AC-13.1e)', () => {
  it('TC-13.6 BVA od > do -> odbijeno', () => {
    expect(buildExport('2026-03-05', '2026-03-04', [work('2026-03-04', h(8), h(16))])).toEqual({ ok: false, code: ExportError.FROM_AFTER_TO });
  });

  it.each([['2026-02-30', '2026-03-04'], ['2026-03-04', '1999-12-31'], ['', '2026-03-04']])('EP neispravan datum %s / %s -> DATE', (f, t) => {
    expect(buildExport(f, t, [])).toEqual({ ok: false, code: ExportError.DATE });
  });

  it('TC-13.2 EP prazan period -> „nema unosa“, fajl se ne pravi', () => {
    expect(buildExport('2026-03-01', '2026-03-31', [work('2026-04-01', h(8), h(16))])).toEqual({ ok: false, code: ExportError.NO_ENTRIES });
  });

  it('TC-13.5a BVA od = do, dan bez unosa, u periodu nema unosa -> „nema unosa“', () => {
    expect(buildExport('2026-03-04', '2026-03-04', [work('2026-03-05', h(8), h(16))])).toMatchObject({ code: ExportError.NO_ENTRIES });
  });

  it('TC-13.5 BVA od = do, dan sa unosom -> 1 red dana + 1 red zbira', () => {
    const r = buildExport('2026-03-04', '2026-03-04', [work('2026-03-04', h(8), h(16))]);
    expect(r.rows.map((x) => x.kind)).toEqual(['day', 'month']);
    expect(rowTexts(r.rows[0])).toEqual(['04.03.2026', 'sreda', 'radni', '08:00–16:00', '8:00', '0:00', '', '8.000,00', '']);
  });

  it('TC-13.5b EP 01.–31.03.2026, unos samo 10.03. -> 31 red dana (i prazni dani) + zbir marta', () => {
    const r = buildExport('2026-03-01', '2026-03-31', [work('2026-03-10', h(8), h(16))]);
    expect(days(r)).toHaveLength(31);
    expect(months(r)).toHaveLength(1);
    expect(rowTexts(days(r)[0])).toEqual(['01.03.2026', 'nedelja', 'vikend', '', '0:00', '0:00', '', '0,00', '']);
    expect(rowTexts(r.rows[31])).toEqual(['Ukupno mart 2026', '', '', '', '8:00', '0:00', '', '8.000,00', 'zarada zaokružena na mesečnom nivou']);
  });

  it('TC-13.7 EP 15.03. – 10.04.2026 -> mart (15–31), zbir marta, april (1–10), zbir aprila', () => {
    const r = buildExport('2026-03-15', '2026-04-10', [work('2026-03-16', h(8), h(16)), work('2026-04-01', h(8), h(17))]);
    const kinds = r.rows.map((x) => (x.kind === 'day' ? x.date : `Σ${x.month}`));
    expect(kinds.slice(0, 2)).toEqual(['2026-03-15', '2026-03-16']);
    expect(kinds[17]).toBe('Σ3');
    expect(kinds[18]).toBe('2026-04-01');
    expect(kinds.at(-1)).toBe('Σ4');
    expect(r.rows).toHaveLength(17 + 1 + 10 + 1);
    expect(months(r).map((m) => [m.from, m.to, m.workMinutes, m.para])).toEqual([
      ['2026-03-15', '2026-03-31', 480, 800000], ['2026-04-01', '2026-04-10', 540, 950000],
    ]);
  });

  it('TC-13.1 EP period sa sva tri tipa unosa -> sve stavke', () => {
    const r = buildExport('2026-03-02', '2026-03-08', [
      work('2026-03-02', h(13), h(19)), work('2026-03-02', h(8), h(12)), annual('2026-03-03', '2026-03-04'), sick('2026-03-05', '2026-03-05'),
    ]);
    const t = r.rows.map(rowTexts);
    expect(t[0]).toEqual(['02.03.2026', 'ponedeljak', 'radni', '08:00–12:00, 13:00–19:00', '10:00', '2:00', '', '11.000,00', '']);
    expect(t[1].slice(6, 8)).toEqual(['godišnji', '8.000,00']);
    expect(t[3].slice(6, 8)).toEqual(['bolovanje', '5.200,00']);
    expect(t[7]).toEqual(['Ukupno mart 2026', '', '', '', '10:00', '2:00', 'godišnji: 2 d, bolovanje: 1 d', '32.200,00', 'zarada zaokružena na mesečnom nivou']);
  });

  it('TC-13.9 EP godišnji pon–ned -> 7 redova; pon–pet godišnji, sub i ned „vikend“ bez odsustva (D-37)', () => {
    const r = buildExport('2026-03-02', '2026-03-08', [annual('2026-03-02', '2026-03-08')]);
    expect(days(r).map((d) => [d.dayType, d.leave])).toEqual([
      ...Array(5).fill(['radni', EntryType.ANNUAL]), ['vikend', null], ['vikend', null],
    ]);
  });

  it('EP praznik: tip „praznik“ i naziv u napomeni', () => {
    const r = buildExport('2026-11-11', '2026-11-11', [work('2026-11-11', h(8), h(12))]);
    expect(rowTexts(r.rows[0]).slice(0, 3)).toEqual(['11.11.2026', 'sreda', 'praznik']);
    expect(rowTexts(r.rows[0])[8]).toMatch(/primirja/i);
  });

  it('TC-13.8 EP dan rada bez cene -> zarada „—“, zbir meseca nepotpun (D-30)', () => {
    const none = { regular: null, overtime: null, weekend: null };
    const r = buildExport('2026-03-02', '2026-03-03', [work('2026-03-02', h(8), h(16)), work('2026-03-03', h(8), h(16), none)]);
    const t = r.rows.map(rowTexts);
    expect(t[1].slice(7)).toEqual(['—', 'bez cene']);
    expect(t[2].slice(7)).toEqual(['8.000,00', 'zarada zaokružena na mesečnom nivou; nepotpuno: 1 dan bez cene']);
  });

  it('AC-13.3 / D-28 dani prikazuju zaokruženo, zbir meseca iz tačnih iznosa: 3 × 7.333,33 -> 22.000,00', () => {
    const r = buildExport('2026-03-02', '2026-03-04', ['02', '03', '04'].map((d) => work(`2026-03-${d}`, h(8), h(15, 20))));
    expect(r.rows.map((x) => rowTexts(x)[7])).toEqual(['7.333,33', '7.333,33', '7.333,33', '22.000,00']);
  });

  it('TC-13.10 BVA 01.01. – 31.12.2028 (prestupna) -> 366 redova dana + 12 redova zbira', () => {
    const r = buildExport('2028-01-01', '2028-12-31', [work('2028-02-29', h(8), h(16))]);
    expect(days(r)).toHaveLength(366);
    expect(months(r)).toHaveLength(12);
    expect(days(r).some((d) => d.date === '2028-02-29')).toBe(true);
  });

  it('EP odsustvo koje počinje pre perioda se računa za dane u periodu', () => {
    const r = buildExport('2026-03-04', '2026-03-05', [annual('2026-03-02', '2026-03-13')]);
    expect(months(r)[0]).toMatchObject({ annualDays: 2, para: 1600000 });
  });

  it('formatHours: BVA 0, 59, 60, 1440 min', () => {
    expect([0, 59, 60, 1440, 77970].map(formatHours)).toEqual(['0:00', '0:59', '1:00', '24:00', '1299:30']);
  });

  it('ne menja ulazne podatke', () => {
    const e = [work('2026-03-02', h(13), h(19)), work('2026-03-02', h(8), h(12))];
    const snap = structuredClone(e);
    buildExport('2026-03-01', '2026-03-31', e);
    expect(e).toEqual(snap);
  });
});

describe('CSV (AC-13.1, AC-13.4)', () => {
  const data = buildExport('2026-03-02', '2026-03-03', [work('2026-03-02', h(8), h(12)), work('2026-03-02', h(13), h(19)), annual('2026-03-03', '2026-03-03')]);
  const text = toCsv(data);

  it('TC-13.3 UTF-8 sa BOM-om, dijakritika ispravna u bajtovima', () => {
    const bytes = new TextEncoder().encode(text);
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toContain('godišnji');
  });

  it('zaglavlje i redovi: separator „;“, CRLF, polje sa „, “ ostaje bez navodnika', () => {
    const lines = text.slice(1).split('\r\n');
    expect(lines[0]).toBe(COLUMNS.join(';'));
    expect(lines[1]).toBe('02.03.2026;ponedeljak;radni;08:00–12:00, 13:00–19:00;10:00;2:00;;11.000,00;');
    expect(lines[2]).toBe('03.03.2026;utorak;radni;;0:00;0:00;godišnji;8.000,00;');
    expect(lines[3]).toBe('Ukupno mart 2026;;;;10:00;2:00;godišnji: 1 d;19.000,00;zarada zaokružena na mesečnom nivou');
    expect(lines.at(-1)).toBe('');
    expect(lines).toHaveLength(5);
  });

  it('polje sa „;“ (napomena nepotpunog meseca) je pod navodnicima; red ima 9 kolona', () => {
    const none = { regular: null, overtime: null, weekend: null };
    const t = toCsv(buildExport('2026-03-02', '2026-03-02', [work('2026-03-02', h(8), h(9), none)]));
    const month = t.slice(1).split('\r\n')[2];
    expect(month).toBe('Ukupno mart 2026;;;;1:00;0:00;;0,00;"zarada zaokružena na mesečnom nivou; nepotpuno: 1 dan bez cene"');
  });

  it('polje sa navodnikom se escape-uje udvajanjem (RFC 4180)', () => {
    const fake = { rows: [{ kind: 'day', date: '2026-03-02', weekday: 'x"y', dayType: 'radni', holiday: null, times: '', workMinutes: 0, overtimeMinutes: 0, leave: null, para: 0 }] };
    expect(toCsv(fake).split('\r\n')[1]).toBe('02.03.2026;"x""y";radni;;0:00;0:00;;0,00;');
  });

  it('AC-13.1 iste kolone u CSV i XLSX', () => {
    const files = unzip(toXlsx(data));
    for (const c of COLUMNS) expect(files['xl/sharedStrings.xml']).toContain(`>${c}<`);
  });
});

describe('XLSX (TC-13.4, AC-13.3)', () => {
  const data = buildExport('2026-03-04', '2026-03-05', [work('2026-03-04', h(8), h(18)), work('2026-03-05', h(8), h(9), { regular: null, overtime: null, weekend: null })]);
  const files = unzip(toXlsx(data));
  const sheet = files['xl/worksheets/sheet1.xml'];

  it('Excel datum: 04.03.2026 = 46085, 01.01.2000 = 36526', () => {
    expect(excelDate('2026-03-04')).toBe(46085);
    expect(excelDate('2000-01-01')).toBe(36526);
  });

  it('TC-13.4 datum, sati i zarada su numeričke ćelije sa formatom', () => {
    expect(sheet).toContain('<c r="A2" s="2"><v>46085</v></c>');
    expect(sheet).toContain(`<c r="E2" s="3"><v>${600 / 1440}</v></c>`);
    expect(sheet).toContain(`<c r="F2" s="3"><v>${120 / 1440}</v></c>`);
    expect(sheet).toContain('<c r="H2" s="4"><v>11000</v></c>');
  });

  it('dan bez cene: zarada je tekst „—“', () => {
    const idx = files['xl/sharedStrings.xml'].split('<si>').findIndex((x) => x.includes('>—<')) - 1;
    expect(sheet).toContain(`<c r="H3" t="s"><v>${idx}</v></c>`);
  });

  it('AC-13.3 zbir meseca je vrednost (bold), ne SUM formula', () => {
    expect(sheet).not.toMatch(/<f>/);
    expect(sheet).toContain('<c r="H4" s="7"><v>11000</v></c>');
    expect(sheet).toContain(`<c r="E4" s="6"><v>${660 / 1440}</v></c>`);
  });

  it('zaglavlje je bold i zamrznuto', () => {
    expect(sheet).toContain('<c r="A1" t="s" s="1">');
    expect(sheet).toContain('state="frozen"');
  });

  it('ime fajla', () => {
    expect(exportFileName(data, 'xlsx')).toBe('radno-vreme_2026-03-04_2026-03-05.xlsx');
  });
});
