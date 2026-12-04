# Zahtevi – moje-radno-vreme v1

Status: odluke D, pravila P i otvorena pitanja O su razrešeni; Task Decomposition (T-00 – T-17) je potvrđen. Stanje implementacije: `docs/status.md`.

Oznake:
- `D-xx` potvrđena odluka
- `REQ-xx` zahtev
- `AC-xx.y` acceptance criterion
- `TC-xx.y` test condition
- `P-xx` izvedeno pravilo (potvrđeno)
- `O-xx` otvoreno pitanje

Tehnike: **EP** (equivalence partitioning), **BVA** (boundary value analysis),
**DT** (decision table), **ST** (state transition), **UC** (use case / E2E scenario),
**EG** (error guessing).

---

## 1. Obim

Evidencija radnog vremena, godišnjeg odmora i bolovanja za jednog korisnika.
Aplikacija je PWA na iPhone-u (iOS 27, Safari), a podaci su samo na telefonu
(IndexedDB). Nema servera, logina ni sinhronizacije.

## 2. Pojmovi

| Pojam | Značenje |
|---|---|
| Unos rada | datum + početak + kraj; interval `[početak, kraj)` |
| Unos odsustva | tip (godišnji / bolovanje) + datum od + datum do (uključno) |
| Dan odsustva | datum iz opsega odsustva koji nije subota, nedelja ni praznik |
| Neradni dan | subota, nedelja ili praznik (REQ-07) |
| Prekovremeno | `max(0, dnevni zbir sati rada − 8h)` |
| Snimak cena | cene iz Podešavanja upisane u unos u trenutku snimanja |

## 3. Potvrđene odluke

| ID | Odluka |
|---|---|
| D-01 | Tipovi unosa: radno vreme, godišnji odmor, bolovanje |
| D-02 | Unos rada: datum, početak, kraj. Bez pauze i opisa. Cena se ne unosi u formi (vidi D-11) |
| D-03 | Smena preko ponoći ne postoji |
| D-04 | Više unosa rada istog dana je dozvoljeno |
| D-05 | Izmena i brisanje unosa |
| D-06 | Pregled zbirova po danu, nedelji i mesecu |
| D-07 | Radni dan je 8h; sve preko 8h je prekovremeno i računa se odmah po unosu |
| D-08 | Export u CSV i XLSX |
| D-09 | Jedan korisnik, iPhone (iOS 27) |
| D-10 | Arhitektura: PWA, podaci na telefonu. Stack: Vanilla JS + IndexedDB + Service Worker |
| D-11 | Podešavanja: cena redovnog sata, cena prekovremenog sata, cena sata vikend/praznik. Svaka ≥ 0, 0 je dozvoljena |
| D-12 | Unos pri snimanju pamti cene iz Podešavanja. Promena cene važi samo za nove unose; izmena unosa zadržava njegove cene |
| D-13 | Preklapanje unosa rada se odbija; dodir (08–12 i 12–16) je dozvoljen |
| D-14 | Kraj > početak, korak 1 min, kraj može biti 24:00 |
| D-15 | Brisanje uz potvrdu u aplikaciji; brisanje je trajno |
| D-16 | Prekovremeno se računa na dnevni zbir svih unosa rada |
| D-17 | Godišnji = 8h × cena redovnog sata × 100%; bolovanje = 8h × cena redovnog sata × 65%. Procenti su fiksni u v1 |
| D-18 | U opsegu odsustva se preskaču subota, nedelja i praznici |
| D-19 | Rad vikendom ili praznikom: jedna cena za sve sate. Prekovremeni sati se prikazuju, ali se ne plaćaju posebno |
| D-20 | Praznici Srbije su ugrađeni (lista u REQ-07), uz pomeranje praznika sa nedelje |
| D-21 | Isti dan ne može imati rad i odsustvo, niti dva odsustva (izuzetak: D-27). Opseg sa 0 dana odsustva se odbija |
| D-22 | Nedelja je ISO (ponedeljak–nedelja), mesec je kalendarski |
| D-23 | Odsustvo se čuva kao jedan unos sa opsegom; izmena i brisanje rade na celom opsegu |
| D-24 | Backup i restore svih podataka u JSON fajl |
| D-25 | Testovi: Vitest (unit), Playwright (E2E, WebKit) |
| D-26 | Ceo kalendarski opseg godišnjeg ili bolovanja (i subota, nedelja i praznik u njemu) zaključan je za unos rada |
| D-27 | Bolovanje prekida godišnji: godišnji se završava dan pre početka bolovanja, a ostatak se briše. Preostale dane korisnik kasnije upisuje ručno |
| D-28 | Zaokružuje se na mesečnom nivou: tačni (nezaokruženi) iznosi se sabiraju, a mesečni zbir se zaokružuje jednom, na 2 decimale (half-up). Dan i nedelja prikazuju svoj tačan iznos zaokružen samo za prikaz, pa zbir prikazanih dana može da odstupi od meseca za nekoliko para |
| D-29 | Godišnji koji bi obuhvatio datum postojećeg bolovanja se odbija |
| D-30 | Unos rada i odsustva je moguć i kada cene nisu određene. Takav unos nema cenu, a zarada mu je „—“. Kada korisnik upiše cene, program uz potvrdu nudi da ih dodeli unosima bez cene |

---

## 4. Zahtevi

### REQ-01 Podešavanja cena

Tri cene: redovni sat, prekovremeni sat i sat vikend/praznik (D-11).

- AC-01.1 Cena prihvata broj ≥ 0 sa najviše 2 decimale.
- AC-01.2 Prazno polje, negativan broj, tekst i više od 2 decimale se odbijaju porukom, a sačuvana vrednost ostaje nepromenjena.
- AC-01.3 Promena cene ne menja zaradu postojećih unosa koji imaju cenu (D-12).
- AC-01.4 Početno stanje svake cene je „nije određeno“, što nije isto što i 0.
- AC-01.5 Kada se cena upiše, a postoje unosi kojima ta cena nedostaje, prikazuje se potvrda sa brojem takvih unosa. „Dodeli“ upisuje cenu samo u polja koja nedostaju, a „Ne sada“ ništa ne menja (D-30).

Dodatni test conditions:

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-01.9 | ST | prvo pokretanje, bez cena | sve tri cene su „nije određeno“ |
| TC-01.10 | ST | 2 unosa bez cene → upis redovne cene → Dodeli | oba unosa dobijaju redovnu cenu, ostale dve cene i dalje nedostaju |
| TC-01.11 | ST | isto kao TC-01.10 → Ne sada | unosi ostaju bez cene |
| TC-01.12 | ST | unos sa cenom 1000 + unos bez cene → upis cene 1200 → Dodeli | prvi ostaje 1000, drugi dobija 1200 |
| TC-01.13 | EP | upis cene 0 uz unose bez cene → Dodeli | unosi dobijaju 0, zarada 0 (ne „—“) |

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-01.1 | BVA | −0,01 | odbijeno |
| TC-01.2 | BVA | 0 | prihvaćeno |
| TC-01.3 | BVA | 0,01 | prihvaćeno |
| TC-01.4 | BVA | 0,001 | odbijeno (3 decimale) |
| TC-01.5 | EP | 1250,50 (validna klasa) | prihvaćeno |
| TC-01.6 | EP | prazno, `abc`, `1e3`, razmak | odbijeno |
| TC-01.7 | EP | `1250,5` i `1250.5` | oba prihvaćena kao 1.250,50 (D-33) |
| TC-01.7a | EP | `1.250,50`, `1,250.50`, `1 250` | odbijeno (separator hiljada se ne unosi) |
| TC-01.7b | BVA | 1000000,00 / 1000000,01 | prihvaćeno / odbijeno (D-34) |
| TC-01.7c | EP | prikaz cene 1250,5 | `1.250,50 RSD` (D-32) |
| TC-01.8 | UC | unos A po ceni 1000 → cena 1200 → unos B | A zadržava 1000, B ima 1200 |

### REQ-02 Unos rada

- AC-02.1 Polja su datum, početak i kraj. Nijedno nije opciono.
- AC-02.2 Pri snimanju unos pamti sve tri cene iz Podešavanja (D-12).
- AC-02.3 Više unosa istog dana je dozvoljeno ako se ne preklapaju (REQ-04).
- AC-02.4 Prekovremeno i zarada dana vide se odmah posle snimanja (D-07).
- AC-02.5 Kod novog unosa rada za dan bez unosa rada, početak i kraj su unapred popunjeni sa `07:00` i `15:00` i mogu se prepisati (D-56). Važi i za subotu, nedelju i praznik.
- AC-02.6 Ako izabrani dan već ima unos rada, polja početak i kraj su prazna (D-56).
- AC-02.7 Pri promeni datuma pravila AC-02.5 i AC-02.6 primenjuju se ponovo, osim ako je korisnik menjao početak ili kraj: tada oba polja ostaju kakva jesu. Promena vrste unosa ne menja ta polja.
- AC-02.8 Izmena postojećeg unosa prikazuje njegova vremena; popunjavanje se ne primenjuje.

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-02.1 | EP | validan datum, 08:00–16:00 | snimljeno, 8h, prekovremeno 0h |
| TC-02.2 | EP | prazan datum / početak / kraj | odbijeno, polje označeno |
| TC-02.3 | UC | unos 08:00–18:00 | dan odmah pokazuje 10h, od toga 2h prekovremeno |
| TC-02.4 | EP | nevalidan datum (npr. 2026-02-30 kroz manipulaciju forme) | odbijeno |
| TC-02.5 | BVA | 31.12.1999 / 01.01.2000 / 31.12.2099 / 01.01.2100 | odbijeno / prihvaćeno / prihvaćeno / odbijeno (D-35) |
| TC-02.6 | EP | datum u budućnosti (npr. sutra) | prihvaćeno (D-35) |
| TC-02.7 | BVA | odsustvo 28.12.2099 – 02.01.2100 | odbijeno (kraj van opsega) |
| TC-02.8 | UC | nov unos, dan bez unosa → odmah „Sačuvaj“ | polja `07:00` / `15:00`; snimljeno, 8h, prekovremeno 0h |
| TC-02.9 | DT | nov unos za dan koji već ima rad 07:00–15:00 | polja prazna |
| TC-02.10 | DT | nov unos za praznu subotu / nedelju / praznik | polja `07:00` / `15:00` |
| TC-02.11 | ST | netaknuta polja, datum: prazan dan → dan sa radom → prazan dan | popunjeno → prazno → popunjeno |
| TC-02.12 | ST | prepisan početak, pa promena datuma na dan sa radom i na prazan dan | oba polja nepromenjena |
| TC-02.13 | EP | izmena unosa 09:00–12:00 | prikazuje `09:00` / `12:00`; promena datuma ih ne menja |
| TC-02.14 | EG | vrsta Rad → Godišnji → Rad, sa netaknutim i sa prepisanim poljima | vremena ista kao pre promene vrste |

### REQ-03 Validacija vremena smene

Interval je `[početak, kraj)`, korak 1 min, opseg 00:00–24:00 (D-14).

- AC-03.1 Kraj mora biti strogo posle početka.
- AC-03.2 Početak je u opsegu 00:00–23:59, kraj u opsegu 00:01–24:00.
- AC-03.3 Sekunde se ne unose; vreme sa sekundama se odbija.
- AC-03.4 Vreme se može upisati i kao četiri cifre bez dvotačke (`0800` → `08:00`), jer numerička tastatura na iPhone-u nema dvotačku (D-54). Ostali oblici (`8:5`, `800`) se odbijaju.

| ID | Tehnika | Ulaz (početak–kraj) | Očekivano |
|---|---|---|---|
| TC-03.1 | BVA | 08:00–08:00 | odbijeno (trajanje 0) |
| TC-03.2 | BVA | 08:00–08:01 | prihvaćeno, 1 min (minimum) |
| TC-03.3 | BVA | 08:00–07:59 | odbijeno |
| TC-03.4 | BVA | 00:00–24:00 | prihvaćeno, 24h (maksimum), prekovremeno 16h |
| TC-03.5 | BVA | 23:59–24:00 | prihvaćeno, 1 min |
| TC-03.6 | BVA | 24:00 kao početak | odbijeno |
| TC-03.7 | BVA | kraj 24:01 / 25:00 | odbijeno |
| TC-03.8 | EP | 22:00–02:00 (preko ponoći) | odbijeno (D-03) |
| TC-03.9 | EP | `8:5`, `ab:cd`, `08:00:30` | odbijeno |

### REQ-04 Preklapanje unosa rada

- AC-04.1 Novi ili izmenjeni unos se odbija ako mu se interval preklapa sa drugim unosom rada istog dana.
- AC-04.2 Dodir intervala nije preklapanje.
- AC-04.3 Pri izmeni se unos ne poredi sam sa sobom.
- AC-04.4 Poruka navodi vreme unosa sa kojim postoji konflikt.

| ID | Tehnika | Postojeći | Novi | Očekivano |
|---|---|---|---|---|
| TC-04.1 | BVA | 08:00–12:00 | 12:00–16:00 | prihvaćeno (dodir) |
| TC-04.2 | BVA | 08:00–12:00 | 11:59–16:00 | odbijeno (1 min preklapanja) |
| TC-04.3 | BVA | 08:00–12:00 | 04:00–08:00 | prihvaćeno (dodir s leve strane) |
| TC-04.4 | BVA | 08:00–12:00 | 04:00–08:01 | odbijeno |
| TC-04.5 | EP | 08:00–12:00 | 09:00–10:00 (unutar) | odbijeno |
| TC-04.6 | EP | 08:00–12:00 | 07:00–13:00 (obuhvata) | odbijeno |
| TC-04.7 | EP | 08:00–12:00 | 08:00–12:00 (isti) | odbijeno |
| TC-04.8 | EP | 08:00–12:00 drugog datuma | 08:00–12:00 | prihvaćeno |
| TC-04.9 | ST | izmena 08:00–12:00 u 08:00–13:00, bez drugih unosa | prihvaćeno (ne poredi sam sa sobom) |
| TC-04.10 | ST | izmena koja uvodi preklapanje sa drugim unosom | odbijeno, stari unos nepromenjen |

### REQ-05 Unos odsustva

- AC-05.1 Polja su tip (godišnji / bolovanje), datum od i datum do; uključno, `od ≤ do`.
- AC-05.2 Dani odsustva su datumi iz opsega osim subote, nedelje i praznika (D-18, REQ-07).
- AC-05.3 Svaki dan odsustva vredi 8h, bez prekovremenog.
- AC-05.4 Pri snimanju unos pamti cenu redovnog sata (D-12).
- AC-05.5 Opseg koji nema nijedan dan odsustva se odbija (D-21).
- AC-05.6 Forma pre snimanja prikazuje broj dana odsustva.

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-05.1 | BVA | od = do = ponedeljak, radni dan | 1 dan |
| TC-05.2 | BVA | od > do za 1 dan | odbijeno |
| TC-05.3 | EP | pet 2026-03-06 – pon 2026-03-09 | 2 dana (pet, pon) |
| TC-05.4 | BVA | od = do = subota | odbijeno (0 dana) |
| TC-05.5 | EP | sub–ned | odbijeno (0 dana) |
| TC-05.6 | EP | opseg sa praznikom 2026-11-11 (sreda), pon 2026-11-09 – pet 2026-11-13 | 4 dana |
| TC-05.7 | EP | opseg samo na prazniku 2026-11-11 | odbijeno (0 dana) |
| TC-05.8 | EP | opseg preko kraja godine, 2026-12-28 – 2027-01-08 | praznici 1.1, 2.1 i 7.1 i vikendi preskočeni: 8 dana (28–31.12. i 4., 5., 6., 8.1.); 2.1.2027 je subota, pa nema pomeranja |
| TC-05.9 | EP | tip nije izabran | odbijeno |

### REQ-06 Konflikti rada i odsustva

Pod „opsegom“ se podrazumeva kalendarski opseg od–do, uključno, sa vikendima i praznicima.

- AC-06.1 Unos rada na bilo koji datum unutar opsega odsustva se odbija (D-26).
- AC-06.2 Odsustvo čiji opseg sadrži datum sa unosom rada se odbija.
- AC-06.3 Dva godišnja, ili dva bolovanja, ne smeju da dele nijedan datum opsega.
- AC-06.4 Godišnji čiji opseg sadrži datum postojećeg bolovanja se odbija (D-29).
- AC-06.5 Bolovanje koje deli datum sa godišnjim prekida godišnji (D-27, P-08): novi `do` godišnjeg je dan pre početka bolovanja. Godišnji se briše ako mu je `od` ≥ početak bolovanja ili ako mu posle skraćenja ne ostaje nijedan dan odsustva.
- AC-06.6 Pre prekida prikazuje se potvrda sa starim i novim opsegom godišnjeg, ili sa porukom da se godišnji briše. „Otkaži“ ne menja ništa i bolovanje se ne snima.
- AC-06.7 Kod odbijanja poruka navodi prvi konfliktni datum i ništa se ne snima.

Datumi: pon 02.03.2026 – pet 13.03.2026; 07.03. i 08.03. su vikend.

| ID | Tehnika | Postojeće | Novo | Očekivano |
|---|---|---|---|---|
| TC-06.1 | DT | godišnji 02.03.–06.03. | rad 04.03. | odbijeno |
| TC-06.2 | BVA | godišnji 02.03.–08.03. | rad sub 07.03. | odbijeno (vikend unutar opsega) |
| TC-06.3 | BVA | godišnji 02.03.–06.03. | rad sub 07.03. | prihvaćeno (van opsega) |
| TC-06.4 | BVA | godišnji 02.03.–06.03. | rad 02.03. / 06.03. / ned 01.03. | odbijeno / odbijeno / prihvaćeno |
| TC-06.5 | DT | bolovanje 02.03.–08.03. | rad sub 07.03. | odbijeno (isto pravilo za bolovanje) |
| TC-06.6 | DT | rad 04.03. | bolovanje 02.03.–06.03. | odbijeno, naveden 04.03. |
| TC-06.7 | DT | godišnji 02.03.–06.03. | godišnji 06.03.–10.03. | odbijeno |
| TC-06.8 | BVA | godišnji 02.03.–06.03. | godišnji 07.03.–13.03. | prihvaćeno (dodir) |
| TC-06.9 | DT | bolovanje 02.03.–04.03. | bolovanje 04.03.–06.03. | odbijeno |
| TC-06.10 | DT | bolovanje 04.03.–06.03. | godišnji 02.03.–13.03. | odbijeno, naveden 04.03. (D-29) |
| TC-06.11 | DT | godišnji 02.03.–13.03. | bolovanje 04.03.–06.03. | potvrda → godišnji 02.03.–03.03. (2 dana), bolovanje 3 dana |
| TC-06.12 | BVA | godišnji 02.03.–13.03. | bolovanje 02.03.–04.03. (isti početak) | potvrda → godišnji obrisan |
| TC-06.13 | BVA | godišnji 02.03.–13.03. | bolovanje 03.03.–05.03. | godišnji 02.03.–02.03. (1 dan) |
| TC-06.14 | BVA | godišnji 02.03.–13.03. | bolovanje 13.03.–16.03. (poslednji dan) | godišnji 02.03.–12.03. (9 dana) |
| TC-06.15 | BVA | godišnji pet 27.02.–13.03. | bolovanje 02.03.–04.03. | godišnji 27.02.–01.03. (1 dan, pet 27.02.) |
| TC-06.16 | EP | godišnji sub 07.03.–13.03. | bolovanje 09.03.–10.03. | ostaje 07.03.–08.03. = 0 dana → godišnji obrisan |
| TC-06.17 | EP | godišnji 02.03.–13.03. | bolovanje pet 27.02.–03.03. (počinje pre) | godišnji obrisan |
| TC-06.18 | DT | godišnji 02.03.–06.03. i 09.03.–13.03. | bolovanje 05.03.–10.03. | prvi → 02.03.–04.03., drugi obrisan |
| TC-06.19 | DT | godišnji 02.03.–13.03. i rad 16.03. | bolovanje 12.03.–16.03. | odbijeno (rad 16.03.), godišnji nepromenjen |
| TC-06.20 | ST | godišnji 02.03.–13.03. | bolovanje 04.03.–06.03. → Otkaži | ništa nije promenjeno |
| TC-06.21 | ST | godišnji 02.03.–13.03., bolovanje 16.03.–17.03. | izmena bolovanja na 11.03.–17.03. | potvrda → godišnji 02.03.–10.03. |
| TC-06.22 | ST | izmena opsega odsustva tako da obuhvati datum sa radom | | odbijeno, stari opseg nepromenjen |

### REQ-07 Praznici Srbije

Ugrađena lista neradnih praznika (D-20, D-31). Izvor: Zakon o državnim i drugim
praznicima u Republici Srbiji („Sl. glasnik RS“ 43/2001, 101/2007, 92/2011), čl. 1, 1a, 2, 3 i 3a.

| Praznik | Datum | Vrsta | Pomera se sa nedelje |
|---|---|---|---|
| Nova godina | 1. i 2. januar | državni | da |
| Sretenje – Dan državnosti | 15. i 16. februar | državni | da |
| Praznik rada | 1. i 2. maj | državni | da |
| Dan primirja | 11. novembar | državni | da |
| Božić (pravoslavni) | 7. januar | verski | **ne** |
| Vaskrs (pravoslavni) | Veliki petak – drugi dan Vaskrsa (pokretno) | verski | **ne** |

Nisu neradni pa ih aplikacija ne tretira kao praznike: Dan pobede (9. maj, državni,
ali se praznuje radno, čl. 3) i dani iz čl. 5 (Sveti Sava, Vidovdan i dr.).

- AC-07.1 Pravoslavni Vaskrs se računa algoritmom (julijanski računar + 13 dana), u opsegu 2000–2099 (D-35).
- AC-07.2 Ako datum **državnog** praznika padne u nedelju, neradni je prvi naredni radni dan, odnosno prvi dan koji nije subota, nedelja ni drugi praznik. Taj dan se tretira kao praznik (čl. 3a).
- AC-07.3 Verski praznici (Božić, Vaskrs) se ne pomeraju.

| ID | Tehnika | Godina / datum | Očekivano |
|---|---|---|---|
| TC-07.1 | EP | Vaskrs 2025 / 2026 / 2028 / 2029 | 20.4.2025, 12.4.2026, 16.4.2028, 8.4.2029 |
| TC-07.2 | EP | Vaskrs 2026 | praznici 10.4. – 13.4.2026 |
| TC-07.3 | BVA | 2027: Vaskrs 2.5. (ned), 2.5. je i Praznik rada | 30.4. – 3.5. Vaskrs; 3.5. je praznik, pa je pomereni dan uto 4.5.2027 (tumačenje čl. 3a, vidi Rizici) |
| TC-07.4 | BVA | 2016: Vaskrs = 1.5. = nedelja | 29.4. – 3.5.2016 neradno |
| TC-07.5 | EP | 11.11.2029 (nedelja) | 12.11.2029 je praznik |
| TC-07.6 | BVA | 1.1.2023 (nedelja), 2.1. ponedeljak već praznik | 3.1.2023 je praznik |
| TC-07.7 | BVA | 15.2.2026 (nedelja), 16.2. ponedeljak već praznik | 17.2.2026 je praznik |
| TC-07.8 | EP | 11.11.2026 (sreda) | samo 11.11. |
| TC-07.9 | BVA | godine 1999 / 2000 / 2099 / 2100 | 1999 i 2100 se odbijaju (D-35); 2000 i 2099 imaju ispravan kalendar |
| TC-07.10 | BVA | Božić 7.1.2029 (nedelja) | 8.1.2029 je radni dan (verski praznik se ne pomera) |
| TC-07.11 | EP | 2.1.2028 (nedelja) | 3.1.2028 je praznik |
| TC-07.12 | EP | 9.5.2026 (Dan pobede) | radni dan, bez cene vikend/praznik |
| TC-07.13 | BVA | 1.5.2033 (nedelja), 2.5. ponedeljak već praznik | 3.5.2033 je praznik |

### REQ-08 Obračun sati i prekovremenog

- AC-08.1 Sati se računaju u celim minutima, po zidnom vremenu (`HH:MM`), bez vremenskih zona (P-03).
- AC-08.2 Prekovremeno za dan = `max(0, zbir minuta rada − 480)`.
- AC-08.3 Nedeljni i mesečni zbir prekovremenog je zbir dnevnih vrednosti.
- AC-08.4 Dani odsustva ulaze u zbir posebno (dani i sati odsustva po tipu) i nemaju prekovremeno (P-05).

| ID | Tehnika | Ulaz (jedan dan) | Očekivano |
|---|---|---|---|
| TC-08.1 | BVA | 08:00–15:59 (7h59m) | prekovremeno 0 |
| TC-08.2 | BVA | 08:00–16:00 (8h) | prekovremeno 0 |
| TC-08.3 | BVA | 08:00–16:01 (8h01m) | prekovremeno 1 min |
| TC-08.4 | EP | 08:00–12:00 + 13:00–19:00 | 10h, prekovremeno 2h |
| TC-08.5 | EP | 3 × 3h | 9h, prekovremeno 1h |
| TC-08.6 | EP | dan bez unosa | 0h, prekovremeno 0 |
| TC-08.7 | BVA | dan promene sata, 2026-03-29, 01:00–04:00 | 3h po zidnom vremenu (P-03) |

### REQ-09 Obračun zarade

Primeri koriste cene: redovni sat 1000, prekovremeni sat 1500, sat vikend/praznik 1800.

- AC-09.1 Radni dan (pon–pet, nije praznik): redovni minuti × redovna cena + prekovremeni minuti × prekovremena cena.
- AC-09.2 Neradni dan (sub, ned, praznik): svi minuti × cena vikend/praznik; prekovremeno se prikazuje, ali ne menja zaradu (D-19).
- AC-09.3 Kada se unosi istog dana razlikuju po snimljenim cenama, minuti se dele hronološki po početku: prvih 480 minuta su redovni, ostali prekovremeni, i svaki minut se plaća po cenama svog unosa (P-01).
- AC-09.4 Dan godišnjeg = 8 × redovna cena × 1,00; dan bolovanja = 8 × redovna cena × 0,65, po ceni snimljenoj u unosu odsustva.
- AC-09.5 Cena 0 daje zaradu 0 bez greške.
- AC-09.6 Tačan iznos se čuva bez gubitka preciznosti, kao ceo broj u jedinici 1/6000 pare: rad = minuti × cena u parama × 100, odsustvo = 480 × cena u parama × procenat. Bez float-a. Deli se sa 6000 i zaokružuje tek po D-28.
- AC-09.7 Ako unosu nedostaje cena potrebna za njegov obračun, zarada dana je „—“, a zbir nedelje i meseca sabira samo poznate iznose i označen je kao nepotpun, sa brojem dana bez cene (D-30). Sati i prekovremeno se računaju normalno.

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-09.1 | EP | sreda 08:00–16:00 | 8 000 |
| TC-09.2 | EP | sreda 08:00–12:00 + 13:00–19:00 | 8h×1000 + 2h×1500 = 11 000 |
| TC-09.3 | EP | subota 08:00–18:00 | 10h×1800 = 18 000, prekovremeno 2h prikazano |
| TC-09.4 | EP | praznik 11.11.2026 (sreda) 08:00–16:00 | 8h×1800 = 14 400 |
| TC-09.5 | EP | 1 dan godišnjeg | 8 000 |
| TC-09.6 | EP | 1 dan bolovanja | 5 200 |
| TC-09.7 | BVA | jedini unos u mesecu: bolovanje 1 dan, redovna cena 999,99 | tačno 5199,948; dan prikazuje 5 199,95; mesec 5 199,95 |
| TC-09.8 | BVA | jedini unos u mesecu: sreda 08:00–08:01, cena 1000 | tačno 16,666…; dan i mesec 16,67 |
| TC-09.9 | BVA | sve cene 0 | zarada 0 |
| TC-09.10 | DT | unos A 08–14 (1000/1500), pa promena cena, unos B 15–19 (1200/1800) | A: 6h×1000; B: 2h×1200 + 2h×1800 = 12 000 ukupno |
| TC-09.11 | BVA | 3 radna dana u mesecu, svaki 08:00–15:20, cena 1000 | svaki dan prikazuje 7 333,33; mesec 22 000,00 (ne 21 999,99) |
| TC-09.12 | BVA | jedini unos u mesecu: 08:00–08:30, cena 10,01 | tačno 5,005 → mesec 5,01 (half-up; float bi mogao dati 5,00) |
| TC-09.13 | BVA | isti ulaz kao TC-09.12, ali 29 min | tačno 4,838… → 4,84 |
| TC-09.14 | EP | sreda 08:00–18:00 bez cena | 10h, prekovremeno 2h, zarada „—“ |
| TC-09.15 | DT | sreda 08:00–18:00, postoji redovna cena, a prekovremena nedostaje | zarada „—“ (nepotpuno), ne samo 8h × redovna |
| TC-09.16 | DT | subota bez prekovremene, a sa cenom vikend/praznik | zarada se računa (prekovremena nije potrebna vikendom) |
| TC-09.17 | EP | mesec: 2 dana sa cenom (8 000 + 8 000), 1 dan bez cene | mesec 16 000,00, „nepotpuno, 1 dan bez cene“ |

### REQ-10 Izmena unosa

- AC-10.1 Izmena prolazi istu validaciju kao novi unos (REQ-03 do REQ-06).
- AC-10.2 Izmena zadržava snimljene cene unosa (D-12).
- AC-10.3 Odbijena izmena ne menja sačuvani unos.
- AC-10.4 Tip unosa se ne može menjati izmenom (P-04).

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-10.1 | ST | izmena vremena validnog unosa | snimljeno, zbirovi ažurirani |
| TC-10.2 | ST | izmena posle promene cena u Podešavanjima | zarada po starim cenama unosa |
| TC-10.3 | ST | izmena datuma sa srede na subotu | dan se obračunava po ceni vikend/praznik iz snimka |
| TC-10.4 | ST | nevalidna izmena, pa otkazivanje | unos nepromenjen |

### REQ-11 Brisanje

- AC-11.1 Brisanje otvara potvrdu sa tipom, datumom i vremenom ili opsegom unosa.
- AC-11.2 „Otkaži“ ne menja ništa; „Obriši“ trajno briše unos, a zbirovi se ažuriraju.
- AC-11.3 Brisanje odsustva briše ceo opseg (D-23).
- AC-11.4 Brisanje ili izmena bolovanja ne vraća deo godišnjeg obrisan prekidom (P-09).

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-11.1 | ST | Obriši → Otkaži | unos postoji |
| TC-11.2 | ST | Obriši → Obriši | unos ne postoji, zbir dana smanjen |
| TC-11.3 | ST | brisanje jednog od dva unosa istog dana | prekovremeno preračunato |
| TC-11.4 | ST | brisanje odsustva pon–pet | svih 5 dana slobodno za novi unos |
| TC-11.5 | ST | prekid iz TC-06.11, pa brisanje bolovanja | godišnji ostaje 02.03.–03.03. |

### REQ-12 Pregled zbirova

- AC-12.1 Za dan, ISO nedelju (pon–ned) i kalendarski mesec prikazuju se sati rada, prekovremeni sati, dani i sati godišnjeg i bolovanja i zarada.
- AC-12.2 Nedeljni pregled sadrži celu nedelju i kad prelazi granicu meseca; mesečni zbir sadrži samo dane tog meseca. Izuzetak: prva i poslednja nedelja opsega 2000–2099 se seku na opseg (D-48).
- AC-12.3 Zarada nedelje i meseca računa se iz tačnih dnevnih iznosa, a ne iz prikazanih zaokruženih vrednosti (D-28).
- AC-12.4 Mesečni pregled jasno označava da je zarada meseca zaokružena na mesečnom nivou.

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-12.1 | BVA | nedelja 30.3. – 5.4.2026 (prelazi mart/april) | nedeljni pregled ima 7 dana; mart sadrži 30–31.3. |
| TC-12.2 | BVA | 2026-12-28 – 2027-01-03 | ISO nedelja 53 godine 2026 |
| TC-12.3 | EP | mesec bez unosa | sve 0 |
| TC-12.4 | BVA | februar 2028 (prestupna) | 29 dana |
| TC-12.5 | EP | nedelja sa radom, godišnjim i bolovanjem | odvojeni zbirovi po tipu |

### REQ-13 Export CSV i XLSX

- AC-13.1 Export proizvoljnog perioda od–do (uključno) u CSV i XLSX sa istim kolonama (D-36).
- AC-13.1a Jedan red po danu. Kolone: datum, dan u nedelji, tip dana (radni / vikend / praznik), vremena rada (npr. `08:00–12:00, 13:00–19:00`), sati rada, prekovremeni sati, odsustvo (godišnji / bolovanje), zarada i napomena (naziv praznika, „bez cene“, oznaka zaokruživanja i nepotpunog meseca, D-51). Sati se prikazuju kao `10:30` (D-52).
- AC-13.1b Svaki datum iz perioda ima svoj red, i dan bez unosa (sati 0, zarada 0,00). Vikend i praznik unutar odsustva imaju red sa tipom dana, bez odsustva (D-37).
- AC-13.1c Posle dana svakog meseca u periodu dolazi red sa zbirom tog meseca (D-28). Period koji počinje ili se završava usred meseca daje zbir samo za dane iz perioda.
- AC-13.1d Period bez ijednog unosa: poruka „Nema unosa za izabrani period“, a fajl se ne pravi.
- AC-13.1e Datum „od“ posle datuma „do“ se odbija.
- AC-13.2 Fajl se snima kroz iOS share sheet / Files.
- AC-13.3 Vrednosti u exportu jednake su vrednostima na ekranu: redovi dana sadrže zaokruženi prikaz, a red zbira meseca mesečno zaokružen iznos (D-28). U XLSX-u se zbir upisuje kao vrednost, ne kao `SUM` formula nad redovima.
- AC-13.4 CSV je UTF-8 sa BOM-om, separator je `;`, a kraj reda CRLF (D-50), pa se `č ć š đ ž` i kolone ispravno vide i u Excel-u sa srpskim podešavanjima.

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-13.1 | EP | period sa sva tri tipa unosa | sve stavke u oba fajla |
| TC-13.2 | EP | prazan period | poruka, fajl se ne pravi |
| TC-13.5 | BVA | od = do, dan sa unosom | 1 red dana + 1 red zbira |
| TC-13.5a | BVA | od = do, dan bez unosa, a u periodu nema unosa | poruka, fajl se ne pravi (AC-13.1d) |
| TC-13.5b | EP | 01.03. – 31.03.2026, unos samo 10.03. | 31 red dana + zbir marta |
| TC-13.6 | BVA | od > do | odbijeno |
| TC-13.7 | EP | 15.03. – 10.04.2026 | redovi za mart, zbir marta (15–31.3.), redovi za april, zbir aprila (1–10.4.) |
| TC-13.8 | EP | dan rada bez cene | zarada „—“, zbir meseca označen kao nepotpun (D-30) |
| TC-13.9 | EP | godišnji pon–ned u periodu | 7 redova; pon–pet godišnji, sub i ned „vikend“ bez odsustva |
| TC-13.10 | BVA | 01.01. – 31.12.2028 (prestupna) | 366 redova dana + 12 redova zbira |
| TC-13.3 | EP | dijakritika u nazivima kolona i tipova | ispravan prikaz u Numbers / Excel-u |
| TC-13.4 | UC | XLSX otvoren u Excel-u | brojevi su numeričke ćelije, ne tekst |

### REQ-14 Backup i restore (JSON)

- AC-14.1 Backup izvozi sve unose i Podešavanja u JSON fajl sa verzijom šeme.
- AC-14.2 Restore validira fajl pre bilo kakve izmene: format, verziju šeme i pravila REQ-01 do REQ-06.
- AC-14.3 Validan fajl zamenjuje sve postojeće podatke tek posle potvrde.
- AC-14.4 Nevalidan fajl se odbija porukom, a postojeći podaci ostaju nepromenjeni.

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-14.1 | UC | backup → obriši podatke → restore | podaci identični originalu (round-trip) |
| TC-14.2 | EP | fajl koji nije JSON / prazan fajl | odbijeno, podaci nepromenjeni |
| TC-14.3 | EP | JSON sa nepoznatom verzijom šeme | odbijeno |
| TC-14.4 | EP | JSON sa preklapajućim unosima ili negativnom cenom | odbijeno |
| TC-14.5 | ST | validan fajl → Otkaži | podaci nepromenjeni |

### REQ-15 PWA i rad na telefonu

- AC-15.1 Aplikacija se dodaje na početni ekran (Add to Home Screen) i radi offline posle prvog učitavanja.
- AC-15.2 Podaci ostaju posle zatvaranja aplikacije i restarta telefona.
- AC-15.3 Forme su upotrebljive na ekranu širine 375 px (bez horizontalnog skrolovanja).

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-15.1 | UC | avionski režim, otvaranje sa početnog ekrana | aplikacija radi, unos se snima |
| TC-15.2 | UC | restart telefona | podaci postoje |
| TC-15.3 | UC | Playwright WebKit, viewport 375×667 | nema horizontalnog skrolovanja |

### REQ-16 Import CSV (format stare aplikacije)

Referentni fajl: `Paycheck.csv`, stvarni podaci: ne menja se, ne commit-uje se (`.gitignore`) i ne koristi se u automatskim testovima.
Test fixture: `tests/fixtures/paycheck-anon.csv`, ista struktura kolona, a svi datumi, smene i cene su izmišljeni. Generiše ga `python3 -I scripts/make-fixture.py` (deterministički).

Format:

| Kolona | Format | Mapiranje |
|---|---|---|
| `Normal: Begin` | `DD/MM/YYYY HH:MM` | datum i početak |
| `Normal: End` | `DD/MM/YYYY HH:MM` | kraj |
| `Overtime` | `-` ili `DD/MM/YYYY HH:MM` | ako postoji vreme: dodatni unos rada `[Normal: End, Overtime)` |
| `Normal hours Hourly cost -  RSD` | broj, decimalna tačka | cena prema tipu dana (D-41) |
| `Overtime Hourly cost -  RSD` | `-` ili broj | `-` → bez cene; broj → cena prekovremenog (D-42) |
| `Job` | tekst | ignoriše se |

- AC-16.1 Zaglavlje mora tačno odgovarati referentnom fajlu (nazivi, redosled, uključujući dvostruki razmak u `-  RSD`). Kod nepoznatog zaglavlja import se odbija.
- AC-16.2 Separator je zarez, polja mogu biti pod navodnicima, a kodiranje je UTF-8 (sa BOM-om ili bez njega). Prihvataju se kraj reda LF i CRLF.
- AC-16.3 Podaci se završavaju na prvom praznom redu. Podnožje (`Total`, zaglavlje i red zbirova) se ignoriše. Neprazan red posle podnožja koji nije deo podnožja je greška.
- AC-16.4 Red bez prekovremenog daje jedan unos rada `[Begin, End)`. Begin i End moraju biti istog datuma; izuzetak je kraj u ponoć zapisan kao sledeći dan 00:00, koji se uvozi kao 24:00 istog dana (D-49).
- AC-16.5 Red sa prekovremenim daje unos `[End, Overtime)`, a i unos `[Begin, End)` ako je End > Begin. Overtime mora biti istog datuma i posle End; sledeći dan 00:00 važi kao 24:00 (D-49).
- AC-16.6 Prekovremeno se ne uvozi kao poseban tip, nego se računa po D-07 / D-16. Za test fixture to daje 15h 45min.
- AC-16.7 Cena iz kolone „Normal hours“ se upisuje kao redovna cena na radni dan, a kao cena vikend/praznik na subotu, nedelju i praznik (D-41). Ostale cene unosa su „bez cene“.
- AC-16.8 Cena > 0 i < 1,00 se uvozi kao 0, a izveštaj navodi broj reda (D-43).
- AC-16.9 Svaki unos prolazi validaciju REQ-02 do REQ-06 (vreme, preklapanje, konflikt sa odsustvom), unutar fajla i prema postojećim podacima.
- AC-16.10 Sve ili ništa (D-39): ako postoji ijedna greška, ništa se ne uvozi, a izveštaj navodi broj reda u fajlu i razlog za svaku grešku.
- AC-16.11 Pre uvoza se prikazuje pregled: broj unosa, period od–do, ukupni sati, prekovremeno, zarada i upozorenja. Podaci se upisuju tek posle potvrde, a „Otkaži“ ne menja ništa.
- AC-16.12 Uvezeni podaci se ne mešaju sa ručnim unosom: posle importa važe ista pravila za izmenu i brisanje.

Očekivani rezultat za `tests/fixtures/paycheck-anon.csv` (u praznu aplikaciju):

| Veličina | Vrednost |
|---|---|
| Unosi rada | 164 (153 dana, od toga 11 sa dva unosa) |
| Sati rada | 1.208h 15min |
| Prekovremeno | 15h 45min |
| Zarada | 1.160.500,00 RSD (podnožje fajla: 1.160.502,08; razlika od 4 subote sa 0.13 → 0, D-43) |
| Upozorenja | 4 (redovi 35, 46, 78, 90) |

Test conditions:

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-16.1 | UC | `paycheck-anon.csv` u praznu aplikaciju | vrednosti iz tabele iznad |
| TC-16.1a | UC | ručno, jednom: pravi `Paycheck.csv` | uvoz uspeva; broj unosa i sati kao u podnožju fajla; zarada kao u podnožju, umanjena za cene < 1,00 (D-43) |
| TC-16.2 | EP | zaglavlje sa jednim razmakom u `- RSD` / kolone drugim redom / kolona manje | odbijeno (AC-16.1) |
| TC-16.3 | EP | prazan fajl / samo zaglavlje | odbijeno, „nema unosa“ |
| TC-16.4 | EP | CRLF umesto LF; UTF-8 BOM | prihvaćeno, isti rezultat |
| TC-16.5 | EP | fajl bez podnožja | prihvaćeno |
| TC-16.6 | EP | datum `2026-05-07 07:00` / `07/05/26 07:00` / `31/02/2026 07:00` | odbijeno, broj reda u izveštaju |
| TC-16.7 | BVA | Begin = End, Overtime `-` | odbijeno (trajanje 0, REQ-03) |
| TC-16.8 | BVA | Begin = End = 15:00, Overtime 15:01 | 1 unos, 1 min |
| TC-16.9 | BVA | Overtime = End | odbijeno |
| TC-16.10 | EP | Overtime sledećeg datuma | odbijeno (D-03) |
| TC-16.11 | EP | 07:00–15:00 sa Overtime 16:30 u istom redu | 2 unosa: 07:00–15:00 i 15:00–16:30 (dodir), prekovremeno 1h30 |
| TC-16.12 | BVA | cena `0.99` / `1` / `0` / `0.13` | 0 + upozorenje / 1,00 / 0 / 0 + upozorenje |
| TC-16.13 | EP | cena `-5`, `abc`, prazno, `640,5` | odbijeno |
| TC-16.14 | BVA | cena `1000000` / `1000000.01` | prihvaćeno / odbijeno (D-34) |
| TC-16.15 | DT | subota sa cenom 1000 | cena vikend/praznik 1000, redovna bez cene, zarada 8.000 |
| TC-16.16 | DT | 11.11.2026 (sreda, praznik) sa cenom 1000 | cena vikend/praznik 1000, zarada 8.000 |
| TC-16.17 | DT | radni dan sa prekovremenim, Overtime cost `0` | prekovremeno se plaća 0 (D-42) |
| TC-16.18 | DT | dva reda istog dana koji se preklapaju | odbijeno, oba broja reda u izveštaju |
| TC-16.19 | DT | red koji se preklapa sa postojećim ručnim unosom | ceo import odbijen, postojeći podaci nepromenjeni |
| TC-16.20 | DT | red na dan postojećeg godišnjeg (i vikend unutar opsega) | ceo import odbijen (D-26) |
| TC-16.21 | ST | svi redovi fixture-a ispravni osim jednog | ništa nije uvezeno (D-39) |
| TC-16.22 | ST | ponovni import istog fajla posle uspešnog | odbijeno (preklapanje sa svim unosima) |
| TC-16.23 | ST | pregled → Otkaži | ništa nije uvezeno |
| TC-16.24 | BVA | datum 31/12/1999 ili 01/01/2100 | odbijeno (D-35) |
| TC-16.25 | EP | neprazan nepoznat red posle praznog reda | odbijeno (AC-16.3) |
| TC-16.26 | BVA | End = sledeći dan 00:00 / 00:01; Overtime = sledeći dan 00:00 | 24:00 istog dana / odbijeno; prekovremeno do 24:00 (D-49) |

### REQ-17 Dashboard

Na vrhu početnog ekrana stoje tri pokazatelja za tekuću kalendarsku godinu (D-44 – D-47).

**Podešavanja → Godišnji odmor, po godini:**
- ukupno dana godišnjeg za tu godinu (npr. 13 za 2026, jer je rad počeo u maju)
- potrošeno pre aplikacije, odnosno dani koji nisu upisani kao unos godišnjeg

Pravila:
- AC-17.1 Oba polja su celi brojevi. Ukupno je u opsegu 0–60, a potrošeno pre u opsegu 0–ukupno (P-12). Decimale, negativni brojevi i tekst se odbijaju.
- AC-17.2 Preostalo = ukupno − potrošeno pre − dani godišnjeg iz aplikacije za tu godinu, uključujući i buduće (D-45). Broje se samo dani odsustva (bez vikenda i praznika, D-18).
- AC-17.3 Godišnji koji prelazi u sledeću godinu računa se po godinama: svaki dan odsustva ide u godinu kojoj pripada njegov datum.
- AC-17.4 Dashboard prikazuje: „Godišnji: preostalo X (planirano Y)“. Y je broj dana godišnjeg posle današnjeg datuma, a „(planirano Y)“ se ne prikazuje kada je Y = 0.
- AC-17.5 Unos ili izmena godišnjeg zbog koje bi preostalo bilo < 0 se odbija, a poruka navodi preostalo (D-46). Ako za tu godinu početno stanje nije upisano, provera se ne radi.
- AC-17.6 Izmena podešavanja koja bi dala preostalo < 0 (npr. smanjenje ukupnog broja dana) se odbija (P-13).
- AC-17.7 Bez početnog stanja za tekuću godinu dashboard prikazuje „Godišnji: nije podešeno“, sa linkom ka Podešavanjima.
- AC-17.8 Bolovanje: broj dana bolovanja (dani odsustva, D-18) od 1.1. do danas, uključno (D-47).
- AC-17.9 Subote: broj subota od 1.1. do danas, uključno, koje imaju bar jedan unos rada, i uvezen. Subota koja je praznik se broji (D-47).
- AC-17.10 Pokazatelji se ažuriraju odmah posle snimanja, izmene, brisanja i importa, kao i posle prekida godišnjeg bolovanjem (D-27), kada se dani vraćaju u preostalo.
- AC-17.11 „Danas“ se uzima iz jednog izvora vremena koji se u testovima može zameniti (injektovan sat).

Primer (danas = 29.11.2026, ukupno 13, potrošeno pre 2, godišnji 02.12. – 04.12.2026):
preostalo 13 − 2 − 3 = **8 (planirano 3)**.

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-17.1 | EP | primer iznad | „preostalo 8 (planirano 3)“ |
| TC-17.2 | BVA | ukupno 13, potrošeno pre 13, bez unosa | preostalo 0 |
| TC-17.3 | BVA | preostalo 3, novi godišnji od 3 dana | prihvaćeno, preostalo 0 |
| TC-17.4 | BVA | preostalo 3, novi godišnji od 4 dana | odbijeno, „preostalo 3“ |
| TC-17.5 | BVA | potrošeno pre = ukupno + 1 | odbijeno |
| TC-17.6 | BVA | ukupno −1 / 0 / 60 / 61 / 12,5 | odbijeno / prihvaćeno / prihvaćeno / odbijeno / odbijeno |
| TC-17.7 | EP | godišnji 28.12.2026 – 08.01.2027 (8 dana: 4 u 2026, 4 u 2027) | 2026 −4, 2027 −4 |
| TC-17.8 | DT | godišnji preko granice godine, a 2027 nema početno stanje | provera samo za 2026 (AC-17.5) |
| TC-17.9 | ST | godišnji 02.12. – 11.12. (8 dana), pa bolovanje od 07.12. | godišnji se skraćuje na 02.12. – 04.12., preostalo +5 |
| TC-17.10 | ST | brisanje godišnjeg | preostalo se povećava |
| TC-17.11 | ST | smanjenje ukupnog broja ispod iskorišćenog | odbijeno (AC-17.6) |
| TC-17.12 | EP | nema početnog stanja za tekuću godinu | „nije podešeno“ |
| TC-17.13 | BVA | danas = 04.12.2026, godišnji 02.12. – 04.12. | planirano 0 (današnji dan nije planiran), oznaka se ne prikazuje |
| TC-17.14 | BVA | bolovanje 30.11. – 02.12.2026, danas = 01.12.2026 | bolovanje 2 (budući dan se ne broji) |
| TC-17.15 | EP | bolovanje pon–ned | 5 dana (vikend se ne broji, D-18) |
| TC-17.16 | EP | bolovanje 2025. godine | ne ulazi u 2026 |
| TC-17.17 | UC | import `paycheck-anon.csv`, danas = 29.11.2026 | subote: 10 (nedelja 21.06. se ne broji) |
| TC-17.18 | BVA | rad u subotu 28.11.2026, danas = 28.11. / 27.11. | broji se / ne broji se |
| TC-17.19 | EP | dva unosa rada iste subote | subota se broji jednom |
| TC-17.20 | BVA | danas = 01.01.2027 | pokazatelji se resetuju na 2027; podaci iz 2026 se ne broje |
| TC-17.21 | UC | Playwright WebKit 375 px | dashboard vidljiv bez skrolovanja, iznad liste unosa |

### REQ-18 Mesečni kalendar na početnoj

U pregledu „Mesec“ prikazuje se kalendar izabranog meseca (D-57 – D-59). Redosled na ekranu: dashboard, kalendar, lista unosa.

- AC-18.1 Kalendar prikazuje sve dane izabranog meseca u 7 kolona; nedelja počinje ponedeljkom. Polja pre prvog i posle poslednjeg dana su prazna (dani susednih meseci se ne prikazuju).
- AC-18.2 Prati isti mesec kao lista i zbirovi: strelice za prethodni i sledeći mesec menjaju sve zajedno, u opsegu 2000–2099. Prikazi „Dan“ i „Nedelja“ nemaju kalendar.
- AC-18.3 Dan sa bar jednim unosom rada je plav, i kada je vikend ili praznik. Više unosa istog dana daje jednu oznaku.
- AC-18.4 Dan sa dnevnim zbirom rada preko 8h ima oznaku „+“ (D-07; važi i za neradni dan, D-19). Tačno 8h nema oznaku.
- AC-18.5 Dan odsustva koji se broji (D-18) je crven sa slovom „B“ za bolovanje, odnosno zelen sa slovom „G“ za godišnji.
- AC-18.6 Godišnji posle današnjeg datuma je svetlije zelen; današnji i prošli su tamnije zeleni. Bolovanje ima istu crvenu bez obzira na datum.
- AC-18.7 Vikend i praznik unutar opsega odsustva nisu obojeni i nemaju slovo.
- AC-18.8 Praznik ima posebnu oznaku broja (narandžasta podvučena crta, ne crvena boja), i kada na taj dan postoji unos.
- AC-18.9 Današnji dan ima okvir, uz svaku drugu oznaku. „Danas“ se uzima iz istog izvora kao u dashboard-u (AC-17.11).
- AC-18.10 Ispod kalendara je legenda: rad, bolovanje (B), godišnji (G), planiran godišnji, praznik, „+“ prekovremeno.
- AC-18.11 Dodir na dan: dan bez unosa rada i van svakog opsega odsustva otvara novi unos sa tim datumom (`#/unos/DATUM`); dan sa radom ili u opsegu odsustva (i vikend i praznik unutar njega) otvara pregled dana (`#/dan/DATUM`).
- AC-18.12 Svaki dan ima tekstualni opis za VoiceOver: dan i datum, „danas“, naziv praznika, vrsta unosa (za godišnji i „planiran“), sati rada i prekovremeno. Značenje ne zavisi samo od boje.
- AC-18.13 Na širini 375 px nema horizontalnog skrolovanja; polje dana je najmanje 44 × 44 px; kontrast broja prema pozadini je najmanje 4,5 : 1 u svetloj i tamnoj temi. Do kraja kalendara sme da se skroluje, a dashboard ostaje na vrhu i vidljiv bez skrolovanja (TC-17.21).
- AC-18.14 Kalendar se ažurira posle snimanja, izmene, brisanja i importa, kao i posle prekida godišnjeg bolovanjem.

| ID | Tehnika | Ulaz | Očekivano |
|---|---|---|---|
| TC-18.1 | BVA | jun 2026 (počinje u ponedeljak) / mart 2026 (počinje u nedelju) | 0 praznih polja pre 1., 5 redova / 6 praznih polja, 6 redova |
| TC-18.2 | BVA | februar 2027 / februar 2028 | 28 dana u 4 reda / 29 dana |
| TC-18.3 | BVA | januar 2000 / decembar 2099 | prikazani; nema prethodnog, odnosno sledećeg meseca |
| TC-18.4 | UC | strelica „sledeći mesec“ | kalendar, zbirovi i lista prikazuju isti mesec |
| TC-18.5 | DT | rad radnim danom / subotom / na praznik | plav; na praznik i oznaka praznika |
| TC-18.6 | BVA | dnevni zbir 7:59 / 8:00 / 8:01; dva unosa 4h + 4h01 | bez „+“ / bez „+“ / „+“ / jedna oznaka sa „+“ |
| TC-18.7 | DT | bolovanje čet–uto | čet, pet, pon, uto crveni sa „B“; sub i ned bez boje |
| TC-18.8 | DT | godišnji preko praznika 11.11.2026 | radni dani zeleni sa „G“; praznik bez zelene i bez „G“, sa oznakom praznika |
| TC-18.9 | BVA | godišnji juče – sutra | juče i danas tamnije zeleni, sutra svetlije |
| TC-18.10 | EP | bolovanje u budućnosti | ista crvena kao prošlo |
| TC-18.11 | EP | današnji dan bez unosa / sa radom | okvir / okvir i plava |
| TC-18.12 | EP | mesec bez unosa | nijedan dan obojen; praznici i današnji dan označeni |
| TC-18.13 | DT | dodir: prazan radni dan / prazan vikend / dan sa radom / dan odsustva / vikend unutar odsustva | novi unos / novi unos / pregled dana / pregled dana / pregled dana |
| TC-18.14 | ST | snimanje rada → izmena datuma → brisanje | oznaka se pojavi → premesti → nestane |
| TC-18.15 | ST | godišnji, pa bolovanje koje ga prekida | dani od početka bolovanja postaju crveni |
| TC-18.16 | EP | opis dana sa radom preko 8h, praznika i planiranog godišnjeg | opis sadrži datum, status, naziv praznika, sate i prekovremeno |
| TC-18.17 | UC | Playwright WebKit 375 px, svetla i tamna tema | nema horizontalnog skrolovanja; polja ≥ 44 px; dashboard vidljiv bez skrolovanja |
| TC-18.18 | EG | prikaz „Dan“ i „Nedelja“ | kalendar se ne prikazuje |

---

## 5. Izvedena pravila (potvrđena 2026-11-29, važe kao odluke)

| ID | Pravilo |
|---|---|
| P-01 | Hronološka podela redovnih i prekovremenih minuta po početku unosa, po cenama unosa u kome minut nastaje (AC-09.3) |
| P-03 | Vreme je zidno (`HH:MM`), bez zona; dan promene sata ne dobija ni ne gubi sat |
| P-04 | Tip unosa se ne menja izmenom; za promenu tipa unos se briše i pravi novi |
| P-05 | Sati odsustva se ne sabiraju sa satima rada; prikazuju se odvojeno |
| P-08 | Ivični slučajevi prekida: godišnji se briše ako počinje istog dana kao bolovanje ili posle njega, ili ako posle skraćenja ostanu samo vikend i praznici. Bolovanje može prekinuti više godišnjih odjednom (TC-06.12 – TC-06.18) |
| P-09 | Obrisani deo godišnjeg se ne vraća automatski kada se bolovanje obriše ili skrati |

P-02 (zaokruživanje), P-06 (rad vikendom u opsegu godišnjeg) i P-07 (unos bez cena) su razrešeni kao D-28, D-26 i D-30.

Naknadno izvedena pravila (sva razrešena):

| ID | Pravilo |
|---|---|
| ~~P-10~~ | Zamenjeno odlukom D-37 |
| ~~P-11~~ | Zamenjeno odlukom D-43 |
| P-12 | Ukupno dana godišnjeg: ceo broj 0–60; potrošeno pre: ceo broj 0–ukupno (potvrđeno) |
| P-13 | Izmena početnog stanja koja bi dala preostalo < 0 se odbija (potvrđeno) |

## 6. Otvorena pitanja (razrešena 2026-11-29)

| ID | Pitanje | Odluka |
|---|---|---|
| O-01 | Praznici prema zakonu | D-31 |
| O-02 | Valuta i format | D-32 |
| O-03 | Export | D-36, D-37 |
| O-04 | Decimalni separator | D-33 |
| O-05 | Gornja granica cene | D-34 |
| O-06, O-07 | Datumi i opseg godina | D-35 |

| ID | Odluka |
|---|---|
| D-31 | Pomeraju se samo državni praznici (Nova godina, Sretenje, Praznik rada, Dan primirja) na prvi naredni radni dan. Božić i Vaskrs se ne pomeraju. Dan pobede nije neradni (zakon, čl. 1–3a) |
| D-32 | Iznosi se prikazuju u RSD, srpski format: `11.000,00 RSD` |
| D-33 | Unos cene prihvata zarez i tačku kao decimalni separator; separator hiljada se ne unosi |
| D-34 | Cena sata je najviše 1.000.000,00. Najgori mesec (31 × 24h po maksimalnoj ceni) ostaje ispod `Number.MAX_SAFE_INTEGER` |
| D-35 | Dozvoljeni datumi: 01.01.2000 – 31.12.2099, uključujući buduće |
| D-36 | Export: proizvoljan period od–do, jedan red po danu, zbir po mesecu, prazan period → poruka bez fajla |
| D-37 | Export prikazuje svaki datum perioda, i dane bez unosa |
| D-38 | Import CSV u formatu stare aplikacije (`Paycheck.csv`), REQ-16 |
| D-39 | Import je sve ili ništa: jedan neispravan red ili konflikt sa postojećim podacima odbija ceo fajl, uz izveštaj (broj reda i razlog). Postojeći podaci se importom nikad ne menjaju |
| D-40 | Uvezeni unos pamti cene iz fajla ako postoje; inače je bez cene (D-30) |
| D-41 | Import: cena iz kolone „Normal hours“ je redovna cena na radni dan, a cena vikend/praznik na subotu, nedelju i praznik |
| D-42 | Import: cena prekovremenog iz fajla se uvozi kako piše, pa i 0 |
| D-43 | Import: cena > 0 i < 1,00 RSD uvozi se kao 0, uz upozorenje u izveštaju |
| D-44 | Dashboard na vrhu: preostali godišnji, dani bolovanja i radne subote, za tekuću godinu |
| D-45 | Godišnji po godini: ukupno + potrošeno pre aplikacije u Podešavanjima; preostalo uključuje i buduće dane, uz „planirano“ |
| D-46 | Godišnji koji bi dao preostalo < 0 se odbija |
| D-47 | Bolovanje i subote: tekuća godina, do danas uključno; bolovanje u danima odsustva, subota sa bar jednim unosom rada |
| D-48 | Nedelja koja izlazi iz opsega 2000–2099 se seče na opseg: nedelja 01.01.2000. ima 2 dana (01.–02.01.), a nedelja 31.12.2099. ima 4 dana (28.–31.12.) |
| D-49 | Import: kraj u ponoć zapisan kao sledeći dan 00:00 (End ili Overtime) uvozi se kao 24:00 istog dana; svako drugo vreme sledećeg dana se odbija (D-03) |
| D-50 | CSV export: UTF-8 sa BOM-om, separator `;`, kraj reda CRLF, navodnici po RFC 4180 |
| D-51 | Export ima i kolonu „Napomena“ (praznik, „bez cene“, zaokruživanje na mesečnom nivou, nepotpun mesec) |
| D-52 | Sati u exportu: `H:MM` (npr. `10:30`); u XLSX-u numerička ćelija formata `[h]:mm` |
| D-53 | XLSX se pravi sopstvenim writer-om bez zavisnosti (`src/core/xlsx.js`) |
| D-54 | Unos vremena: `HH:MM` ili četiri cifre `HHMM` (pretvara se u `HH:MM`) |
| D-55 | Objavljivanje: GitHub Pages (HTTPS), objavljuje se samo `src/`; Service Worker kešira celu aplikaciju (offline), nova verzija se aktivira posle „Osveži“; CSP dozvoljava samo isti sajt; traži se trajno čuvanje (`navigator.storage.persist()`) |
| D-56 | Podrazumevana smena u novom unosu rada je `07:00`–`15:00`, fiksno u v1 (ne podešava se); ne popunjava se ako dan već ima unos rada, a ne primenjuje se na izmenu ni na import (potvrđeno 04.12.2026) |
| D-57 | Početna u pregledu „Mesec“ ima mesečni kalendar između dashboard-a i liste unosa; nedelja počinje ponedeljkom (potvrđeno 04.12.2026) |
| D-58 | Oznake dana: rad plavo; bolovanje crveno sa „B“; godišnji zeleno sa „G“, posle današnjeg datuma svetlije; „+“ za dan preko 8h; praznik posebnom oznakom broja, ne crvenom; današnji dan okvirom; vikend i praznik unutar odsustva bez boje (potvrđeno 04.12.2026) |
| D-59 | Dodir na dan u kalendaru: prazan dan van odsustva otvara novi unos za taj datum, a dan sa radom ili u opsegu odsustva pregled dana (potvrđeno 04.12.2026) |

## 7. Van opsega v1

- Smena preko ponoći, pauze i opis unosa
- Više korisnika, login, server i sinhronizacija između uređaja
- Verski praznici drugih konfesija
- Posebne cene za vikend i za praznik odvojeno; prekovremeno vikendom kao poseban iznos
- Podesivi procenti za godišnji i bolovanje
- Undo i korpa za obrisane unose
- Automatski backup
- Automatski prenos neiskorišćenog godišnjeg u sledeću godinu (ručno: upisati ukupno za novu godinu)
- Dashboard za prethodne godine

## 8. Rizici

| Rizik | Mera |
|---|---|
| Gubitak podataka (brisanje Safari podataka, gubitak telefona) | REQ-14; redovan ručni backup u Files/iCloud |
| iOS briše storage PWA koja nije na početnom ekranu | koristiti isključivo sa početnog ekrana (REQ-15) |
| Greška u kalendaru praznika | D-31; unit testovi TC-07.x za više godina |
| Tumačenje čl. 3a kada se pomereni dan poklopi sa Vaskrsom (2027) | TC-07.3; pre maja 2027 uporediti sa zvaničnim saopštenjem Vlade |
| Izmena zakona posle 92/2011 | pre izdanja proveriti prečišćen tekst u „Sl. glasniku“; kalendar praznika u kodu držati na jednom mestu |
| Greška zaokruživanja u zaradi | celobrojno računanje (AC-09.6), D-28, TC-09.7 – TC-09.13 |
| Zbir dana u Excel-u ne odgovara mesecu (posledica D-28) | AC-12.4 i AC-13.3; korisnik je upoznat |
| Playwright WebKit nije isto što i Safari na iOS 27 | ručni smoke test na telefonu pre izdanja |
