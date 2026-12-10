"""Static US replacement-budget reference catalog, reviewed 2026-12-09.
Not live quotes, diagnosis or a parts-fitment database. No external calls.
"""
from dataclasses import dataclass

RP = 'https://repairpal.com/estimator/'
# Use the observed index URL; the current index changes monthly.
TIRE = 'https://www.tires-easy.com/tire-price-index'

@dataclass(frozen=True)
class Entry:
    low: int
    high: int
    source: str
    job: str
    parts: tuple[int, int] | None = None
    labor: tuple[int, int] | None = None

GENERAL = {
    'Brake Pads': Entry(335, 394, RP+'brake-pad-replacement-cost', 'Published brake pad replacement job', (213,215), (122,179)),
    'Brake Rotors': Entry(574, 698, RP+'brake-rotor-replacement-cost', 'Published brake rotor replacement job', (406,452), (168,247)),
    'Tires': Entry(420, 1146, TIRE, 'Four installed tires; November 2026 sample of popular US vehicles'),
    'Battery': Entry(456, 493, RP+'battery-replacement-cost', 'Low-voltage battery replacement; not traction battery'),
    'Suspension Struts': Entry(1144, 1348, RP+'suspension-shock-or-strut-replacement-cost', 'Published shock/strut replacement job; quantity varies'),
    'Wheel Bearings': Entry(346, 504, RP+'wheel-bearing-replacement-cost', 'Published wheel bearing replacement job'),
    'Ball Joints': Entry(307, 452, RP+'suspension-ball-joint-replacement-cost', 'Published ball joint replacement job'),
    'Spark Plugs': Entry(288, 399, RP+'spark-plug-replacement-cost', 'Published spark plug replacement job'),
    'Glow Plugs': Entry(290, 380, RP+'glow-plug-replacement-cost', 'Published glow plug replacement job'),
    'Fuel Pump': Entry(1344, 1513, RP+'fuel-pump-replacement-cost', 'Published fuel pump replacement job'),
}
HIGHLANDER = RP+'toyota/highlander/2012/'
SPECIFIC = {
    ('toyota','highlander',2012,'Brake Pads'): Entry(327,384,HIGHLANDER+'brake-pad-replacement-cost','Published brake pad replacement job'),
    ('toyota','highlander',2012,'Ball Joints'): Entry(208,264,HIGHLANDER+'suspension-ball-joint-replacement-cost','Published ball joint replacement job'),
    ('toyota','highlander',2012,'Suspension Struts'): Entry(847,1006,HIGHLANDER+'suspension-shock-or-strut-replacement-cost','Published shock/strut replacement job; quantity varies'),
}

def estimate_cost(part, vehicle):
    part = 'Battery' if part == 'Low-voltage battery' else part
    try: year = int(vehicle.get('year'))
    except (ValueError, TypeError): year = None
    key = (str(vehicle.get('make') or '').strip().lower(), str(vehicle.get('model') or '').strip().lower(), year, part)
    # Highlander data is for the non-hybrid model; don't use for unidentified or hybrid trim.
    specific = SPECIFIC.get(key) if vehicle.get('powertrain') == 'gasoline' else None
    entry = specific or GENERAL.get(part)
    if not entry:
        return {'estimated_cost': None, 'cost_estimate': None}
    def band(pair):
        return {'low': pair[0], 'high': pair[1]} if pair else None
    return {'estimated_cost': (entry.low + entry.high + 1)//2,
            'cost_estimate': {'low': entry.low, 'high': entry.high, 'currency': 'USD',
                              'scope': 'vehicle_reference' if specific else 'us_reference',
                              'source': entry.source, 'job': entry.job,
                              'parts': band(entry.parts), 'labor': band(entry.labor),
                              'reviewed_on': '2026-12-09'}}
