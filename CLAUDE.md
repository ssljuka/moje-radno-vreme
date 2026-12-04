# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# Projekat: moje-radno-vreme

## Cilj
Evidencija radnog vremena, godišnjeg odmora i bolovanja, sa obračunom
prekovremenog rada i zarade. v1: jedan korisnik, PWA na iPhone-u (iOS 27).

Zahtevi, acceptance criteria i test conditions: `docs/zahtevi.md`
(ID-jevi `D-`, `REQ-`, `AC-`, `TC-`, `P-`, `O-`). On je izvor istine za
poslovna pravila. Kod i testovi treba da referenciraju ID-jeve.

## Stack
- Vanilla JS (HTML/CSS/JS), bez framework-a
- IndexedDB za podatke, Service Worker za offline rad
- Nema servera ni baze van telefona
- XLSX export: sopstveni writer bez zavisnosti (`src/core/xlsx.js`, ZIP bez kompresije + Office Open XML)

## Ključna poslovna pravila (detalji u docs/zahtevi.md)
- Interval rada je `[početak, kraj)`, zidno vreme u minutima, kraj do 24:00,
  bez prelaska ponoći.
- Prekovremeno: `max(0, dnevni zbir − 8h)`.
- Unos pri snimanju pamti cene iz Podešavanja (snimak); promena cene ne menja istoriju.
  Cena može biti „nije određeno“ (≠ 0): tada je zarada „—“, a cena se kasnije
  dodeljuje uz potvrdu (D-30).
- Neradni dan (sub, ned, praznik): jedna cena vikend/praznik za sve sate.
- Godišnji 100%, bolovanje 65% od 8h × redovna cena; fiksno u v1.
- Praznici Srbije su ugrađeni: pravoslavni Vaskrs se računa. Samo državni praznik
  sa nedelje se pomera na prvi naredni radni dan; Božić i Vaskrs se ne pomeraju (D-31).
- Datumi 2000–2099; iznosi u RSD (`11.000,00 RSD`); cena 0 – 1.000.000,00.
- Dashboard (REQ-17): preostali godišnji po godini (ukupno − potrošeno pre aplikacije
  − upisani dani, i budući), dani bolovanja i radne subote do danas. „Danas“ mora
  biti injektovan radi testova.
- Iznosi se računaju celobrojno (jedinica 1/6000 pare, bez float-a), a zaokružuje
  se tek mesečni zbir (D-28).
- Ceo kalendarski opseg odsustva je zaključan za rad. Bolovanje prekida godišnji
  (godišnji se skraćuje), a godišnji preko bolovanja se odbija.

## Okruženje
Linux, Node ≥ 22, npm, Python 3 (statički dev server). Nema build koraka: aplikacija
su čisti ES moduli iz `src/`; npm služi samo za alate za testove i lint.
Spoljne biblioteke za aplikaciju se kopiraju u `src/vendor/` (ne preko npm-a).
Objavljivanje: GitHub Pages preko `.github/workflows/pages.yml` (lint, `sw:check`, unit i E2E, pa objava samo `src/`);
adresa `https://ssljuka.github.io/moje-radno-vreme/` (podputanja: sve putanje u `src/` moraju biti relativne).
Testiranje na telefonu: T-17 (ručno).

## Struktura
- `src/core/` - čista poslovna logika (bez DOM-a i IndexedDB-a); „danas“ se prosleđuje kao parametar
- `src/storage/` - IndexedDB repozitorijum (T-08)
- `src/ui/` - ekrani (T-12 – T-15); `src/main.js` je ulazna tačka, `src/index.html` stranica
- `tests/unit/` - Vitest (`*.test.js`), `tests/e2e/` - Playwright (`*.spec.js`), `tests/fixtures/` - test podaci
- `docs/zahtevi.md` - zahtevi i test conditions

## Komande
- Instalacija: `npm ci` (WebKit za Playwright: `npx playwright install webkit`)
- Pokretanje: `npm run serve` → http://127.0.0.1:4173
- Unit testovi: `npm test`; jedan fajl: `npx vitest run tests/unit/<fajl>.test.js`;
  jedan test: `npx vitest run -t '<naziv>'`
- E2E: `npm run test:e2e` (sam podiže server; WebKit, profil iPhone SE 3rd gen, 375×667);
  jedan test: `npx playwright test -g '<naziv>'`
- Sve: `npm run test:all`
- Lint: `npm run lint`
- Service Worker keš: posle svake izmene u `src/` pokreni `npm run sw:update` (inače unit test i CI padaju);
  provera: `npm run sw:check`. Ikonice: `python3 -I scripts/make-icons.py`
- Nove dev zavisnosti: `npm install -D -E --before=<danas − 14 dana> <paket>`

## Konvencije
TODO: imenovanje, stil, pravila specifična za projekat.

## Ograničenja
TODO: fajlovi / API koji se ne menjaju; bezbednosna i poslovna pravila.

## Testiranje
- Alati (planirano): Vitest (unit), Playwright (E2E, WebKit)
- Visok rizik (testirati prvo): obračun prekovremenog i zarade, kalendar praznika,
  preklapanje i konflikti unosa, backup/restore
- Test podaci: TODO. `Paycheck.csv` u korenu je referentni format za import (REQ-16)
  i ne sme se menjati; za fixture-e u testovima praviti anonimizovane kopije.

## Van opsega
Vidi `docs/zahtevi.md`, sekcija 7.
