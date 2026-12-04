# Status – moje-radno-vreme

Stanje na dan: 2026-12-04. Detalji zahteva: `docs/zahtevi.md`.

## Urađeno

| Zadatak | Modul | Sadržaj |
|---|---|---|
| T-00 | setup | npm alati (Vitest 5.1.0, Playwright 1.65.1/WebKit, ESLint 10.15.0), bez build koraka, `CLAUDE.md` komande |
| T-01 | `src/core/time.js`, `date.js` | vreme `HH:MM` 00:00–24:00, validacija smene, ISO datum 2000–2099, `addDays`, `dayOfWeek` |
| T-02 | `src/core/calendar.js` | pravoslavni Vaskrs, praznici Srbije, pomeranje državnih praznika (čl. 3a), tip dana, ISO nedelja |
| T-03 | `src/core/money.js` | cena (zarez/tačka, 0–1.000.000,00), celobrojni iznosi (1/6000 pare), half-up, format RSD |
| T-04 | `src/core/entries.js`, `rules.js` | model unosa (sa snimkom cena `prices`, null = nije određeno); preklapanje rada, zaključan opseg odsustva, odsustvo preko odsustva, godišnji preko bolovanja |
| T-05 | `src/core/leave.js` | dani odsustva (bez vikenda i praznika), opseg od 0 dana, plan prekida godišnjeg bolovanjem |
| T-06a | `src/core/calc.js` | obračun dana: minuti, prekovremeno, hronološka podela po cenama unosa, vikend/praznik, odsustvo 100/65 %, „—“ bez potrebne cene |
| T-06b | `src/core/calc.js` | zbirovi perioda, ISO nedelje i meseca: tačan zbir, jedno zaokruživanje (D-28), „nepotpuno“ sa brojem dana bez cene; prva i poslednja nedelja 2000–2099 se seku na opseg (D-48) |
| T-07 | `src/core/dashboard.js` | početno stanje godišnjeg (0–60), preostalo i planirano po godini, odbijanje preostalog < 0 (unos i podešavanja), bolovanje i radne subote do danas |
| T-08 | `src/storage/db.js`, `repo.js` | IndexedDB šema v1 (unosi, podešavanja, godišnji po godini), transakcija sve ili ništa, snimak cena, izmena zadržava cene, atomski prekid godišnjeg uz potvrdu, „Dodeli“ cene koje nedostaju |
| T-09 | `src/core/importCsv.js`, `repo.importEntries` | import CSV-a stare aplikacije: tačno zaglavlje, BOM/CRLF, navodnici, podnožje, cene po tipu dana (D-41 – D-43), ponoć kao sledeći dan 00:00 (D-49), svi konflikti sa brojem reda, pregled pre potvrde, atomski upis sa ponovnom proverom |
| T-10 | `src/core/export.js`, `xlsx.js` | export perioda: red za svaki dan i zbir po mesecu (D-28), CSV (UTF-8 sa BOM-om, „;“, CRLF) i XLSX iz sopstvenog writer-a bez zavisnosti (numeričke ćelije, zbir kao vrednost) |
| T-11 | `src/core/backup.js`, `repo.exportAll` / `replaceAll` | backup u JSON (format, verzija šeme 1, deterministički redosled), restore: provera formata, verzije, cena, početnih stanja, svakog unosa i pravila REQ-04 – 06, sve greške sa putanjom; atomska zamena posle potvrde |
| T-12 | `src/ui/` (app, settings, dom, clock, messages), `index.html`, `styles.css` | osnova UI-ja: hash ruter, donji meni, poruke i greške baze; Podešavanja: tri cene (prazno = nije određeno), „Dodeli“ / „Ne sada“ u `<dialog>`, godišnji po godini sa listom preostalog; 375 px, tamna tema, polja ≥ 16 px / 44 px |
| T-13 | `src/ui/entryForm.js`, `home.js`, `components.js` | unos rada (datum, početak, kraj; „0800“ → 08:00) i odsustva (broj dana uživo), izmena sa zaključanom vrstom, brisanje uz potvrdu, potvrda prekida godišnjeg, poruke konflikta sa vremenom / prvim datumom / preostalim; početna: lista unosa po mesecu |
| T-14 | `src/ui/overview.js`, `home.js` | dashboard na vrhu početne (preostali godišnji i planirano, bolovanje, radne subote), pregledi dan / nedelja / mesec sa zbirovima (sati, prekovremeno, godišnji i bolovanje u danima i satima, zarada iz tačnih iznosa), oznaka mesečnog zaokruživanja i nepotpunog zbira |
| T-15 | `src/ui/data.js`, `files.js` | ekran Podaci: export CSV / XLSX za period, backup, restore (provera pa potvrda zamene), import CSV (greške po redu ili pregled pa potvrda); fajl kroz iOS share sheet (Web Share API), rezerva preuzimanje; fajl > 10 MB se odbija pre čitanja |
| T-16 | `src/sw.js`, `manifest.webmanifest`, `icons/`, `ui/pwa.js`, `scripts/`, `.github/workflows/pages.yml` | PWA: manifest i ikonice, Service Worker (keš cele aplikacije, offline, „Osveži“ za novu verziju), CSP, trajno čuvanje sa statusom na ekranu Podaci; workflow za GitHub Pages (akcije zakucane na SHA) |
| D-56 | `src/ui/entryForm.js` | novi unos rada: polja unapred `07:00`–`15:00` za dan bez rada, prazna za dan sa radom; vremena koja je korisnik menjao ostaju (AC-02.5 – AC-02.8) |
| REQ-18 | `src/core/monthCalendar.js`, `src/ui/calendarView.js`, `home.js`, `styles.css` | mesečni kalendar na početnoj (D-57 – D-59): rad plavo, bolovanje „B“, godišnji „G“ (planiran svetliji), „+“ preko 8h, praznik, današnji dan, legenda, opisi za VoiceOver; dodir otvara novi unos ili pregled dana |

Ostalo: `.gitignore` (sa `Paycheck.csv`), sintetički fixture `tests/fixtures/paycheck-anon.csv` (generator `scripts/make-fixture.py`),
referentni fixture-i za Vaskrs, ISO nedelje i prenete praznike (2000–2099). Pre objavljivanja (04.12.2026) istorija T-00 – T-16 je spojena u jedan commit, bez stvarnih podataka. Dev zavisnost: fake-indexeddb 6.2.8.

## Potvrđene odluke

Sve odluke D-01 – D-59 i pravila P-01 – P-13 su potvrđeni (vidi `docs/zahtevi.md`, sekcije 3, 5 i 6). Ključne:
PWA, podaci na telefonu (Vanilla JS + IndexedDB); snimak cena uz unos; prekovremeno preko 8h dnevno;
vikend/praznik jedna cena; godišnji 100 %, bolovanje 65 %; bolovanje prekida godišnji;
zaokruživanje na mesečnom nivou; import formata stare aplikacije (sve ili ništa); dashboard za tekuću godinu.

## Otvoreno

- Nema otvorenih pitanja u zahtevima.
- Nije provereno: tumačenje praznika 2027 (TC-07.3) prema saopštenju Vlade; prečišćen tekst zakona posle 92/2011.
- XLSX: sopstveni writer (odluka u T-10); proveren Python `zipfile`/XML i LibreOffice-om. Otvaranje u Numbers i Excel-u (TC-13.3, TC-13.4) nije posebno potvrđeno.
- Objavljivanje (D-55): repo je **javan** (odluka 04.12.2026). Stvarni podaci su pre prvog push-a uklonjeni iz fixture-a,
  zahteva i istorije. `Paycheck.csv` ostaje samo lokalno (`.gitignore`).
- TC-04.1 (E2E, dodir intervala) je 04.12.2026 jednom pao; poruka o grešci nije sačuvana. Verovatan uzrok je lažni baner
  „nova verzija“ (vidi defekte): TC-04.3 iz iste grupe je pod opterećenjem padao zbog njega. Nije potvrđeno za TC-04.1.
- T-12 – T-15 (UI): `QuotaExceededError` → poruka „memorija je puna, napravi backup“; `InvalidStateError` posle nadogradnje u drugoj kartici → „osveži stranicu“.
- Netestirano (nije izvodljivo van uređaja): stvarno brisanje podataka u Safari-ju i stvarno puna memorija; kvota je testirana simulacijom greške.

## Rezultati testova (poslednje pokretanje)

| Skup | Rezultat |
|---|---|
| Lint | 0 grešaka |
| Unit (Vitest) | 891 / 891, bez unhandled errors (i u TZ Pacific/Kiritimati i America/Adak) |
| E2E (Playwright, WebKit, 375 px) | 184 / 184 (… kalendar 27, podrazumevana smena 13, Podaci 21, PWA 5: offline, manifest, CSP, trajno čuvanje); pre kalendara: 3 ponavljanja 471 / 471, `entries` + `settings` pod opterećenjem CPU-a 606 / 606; kalendar 3 ponavljanja 81 / 81; mutation testing kalendara 21 / 21 |
| Mutation testing T-01 – T-16 | 225 od 230 ubijeno; 4 equivalent mutants (calendar M5, leave M5, calc M3, overview O7); dashboard M7 otkrio suvišnu proveru, uklonjena |

Defekti nađeni i ispravljeni: pri prvoj instalaciji se povremeno prikazivao baner „Dostupna je nova verzija“, jer `clients.claim()`
postavi `controller` pre obrade stanja `installed`; sada se ažuriranje određuje po `reg.active` (T-16, 04.12.2026; CI run 47395833359,
reprodukovano u WebKit-u pod opterećenjem: 13 padova pre ispravke, 0 posle; prava nova verzija proverena posebno); `runTx` je pri prekidu transakcije sa više zahteva na čekanju ostavljao odbijanje bez handler-a (Vitest `exit=1`) (T-08, 04.12.2026); ime backup fajla po UTC datumu (posle ponoći jučerašnji datum) (T-15);
polja za datum sa `inputmode="decimal"` (T-13); `runTx` je kod prekida transakcije od strane baze prijavljivao posledičnu grešku
(AbortError) umesto uzroka (QuotaExceededError) (T-08); Playwright profil 320 px umesto 375 px (T-00); pogrešno očekivanje u testu
o redosledu naziva praznika (T-02); nedostajao test za prekoračenje u `sumUnits` (T-03).

## Ručno testiranje na iPhone-u

| Provera | Rezultat (potvrda korisnika, posle objave 04.12.2026) |
|---|---|
| T-17 smoke test | prošao, aplikacija radi dobro; pojedinačne stavke (offline, restart, share sheet, Numbers/Excel, VoiceOver) nisu posebno prijavljene |
| TC-16.1a import pravog `Paycheck.csv` | prošao, uvoz u redu |
| Kalendar (REQ-18, `f0590eb`) | prošao, sve radi dobro; pojedinačne stavke (VoiceOver, obe teme) nisu posebno prijavljene |

## Sledeći korak

Aplikacija je objavljena na `https://ssljuka.github.io/moje-radno-vreme/` (GitHub Pages; svaki push na `main`
prolazi testove i objavljuje novu verziju). Svi planirani zadaci T-00 – T-17 i kalendar (REQ-18) su završeni. Ostaju otvorene stavke iz odeljka „Otvoreno“.
