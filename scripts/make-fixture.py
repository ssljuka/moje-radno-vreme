#!/usr/bin/env python3
"""Generator sintetičkog fixture-a tests/fixtures/paycheck-anon.csv (REQ-16).

Svi datumi, smene i cene su izmišljeni. Skripta je deterministička.
Pokretanje: python3 -I scripts/make-fixture.py
"""
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / 'tests' / 'fixtures' / 'paycheck-anon.csv'
HEADER = ('Normal: Begin,Normal: End,Overtime,Normal hours Hourly cost -  RSD,'
          'Overtime Hourly cost -  RSD,Job')
FOOTER_HEADER = ('Normal hours Duration,Normal hours Earning,Overtime Duration,Overtime Earning,'
                 'Work hours Duration,Work hours Earning,Total Duration,Total Earning')

FIRST, LAST = date(2026, 2, 2), date(2026, 8, 31)

# Radni dani bez rada: praznici i izmišljene pauze. 01.05. (praznik) se namerno radi.
SKIP = {date(2026, 2, 16), date(2026, 2, 17), date(2026, 4, 10), date(2026, 4, 13),
        *(date(2026, 7, d) for d in range(13, 18))}

# Vikendi sa radom: datum -> (početak, kraj, cena); najviše 8h, bez prekovremenog.
WEEKEND = {
    date(2026, 2, 14): ('08:00', '14:00', '1000'),
    date(2026, 2, 28): ('08:00', '16:00', '1000'),
    date(2026, 3, 14): ('09:00', '13:00', '0.13'),
    date(2026, 3, 28): ('09:00', '13:00', '0.13'),
    date(2026, 4, 18): ('08:00', '12:30', '1000'),
    date(2026, 5, 9): ('09:00', '13:00', '0.13'),
    date(2026, 5, 23): ('09:00', '13:00', '0.13'),
    date(2026, 6, 6): ('10:00', '15:00', '0'),
    date(2026, 6, 20): ('08:00', '16:00', '0'),
    date(2026, 6, 21): ('09:00', '12:00', '0'),  # nedelja: ne broji se u radne subote
    date(2026, 8, 8): ('08:00', '14:00', '1000'),
}

# Dani sa dodatnim redom prekovremenog (Begin = End, Overtime = kraj prekovremenog).
OVERTIME = {
    date(2026, 2, 5): '17:00', date(2026, 2, 24): '17:30', date(2026, 3, 11): '18:00',
    date(2026, 3, 31): '17:00', date(2026, 4, 22): '16:30', date(2026, 5, 14): '18:30',
    date(2026, 6, 2): '17:00', date(2026, 6, 25): '17:30', date(2026, 7, 8): '19:00',
    date(2026, 8, 4): '17:00', date(2026, 8, 20): '16:45',
}


def stamp(day, hm):
    return f'{day:%d/%m/%Y} {hm}'


def minutes(hm):
    h, m = hm.split(':')
    return int(h) * 60 + int(m)


def duration(total):
    h, m = divmod(total, 60)
    return f'{h} Hours' + (f' and {m} Min' if m else '')


def build():
    rows, normal, extra, earning = [], 0, 0, Decimal(0)

    def add(day, start, end, price):
        nonlocal normal, earning
        rows.append(f'{stamp(day, start)},{stamp(day, end)},-,{price},-,""')
        worked = minutes(end) - minutes(start)
        normal += worked
        earning += Decimal(price) * worked / 60

    day = FIRST
    while day <= LAST:
        if day in WEEKEND:
            add(day, *WEEKEND[day])
        elif day.weekday() < 5 and day not in SKIP:
            add(day, '08:00', '16:00', '1000')
            if day in OVERTIME:
                end = OVERTIME[day]
                rows.append(f'{stamp(day, "16:00")},{stamp(day, "16:00")},{stamp(day, end)},0,0,""')
                extra += minutes(end) - minutes('16:00')
        day += timedelta(days=1)

    money = f'{earning.quantize(Decimal("0.01"))}  RSD'
    total = duration(normal + extra)
    footer = ','.join([duration(normal), money, duration(extra), '0  RSD', total, money, total, money])
    return '\n'.join([HEADER, *rows, '', 'Total', FOOTER_HEADER, footer]), rows


if __name__ == '__main__':
    text, rows = build()
    # Svaki predviđeni dan prekovremenog i vikenda mora da završi u fajlu.
    assert sum(',0,0,""' in r for r in rows) == len(OVERTIME)
    assert all(any(r.startswith(f'{d:%d/%m/%Y}') for r in rows) for d in WEEKEND)
    OUT.write_bytes(text.encode('utf-8'))
    print(f'{OUT.name}: {len(rows)} redova')
