"""Conservative service-history overlay; does not modify ML probabilities."""
from datetime import date, datetime, timezone
import re

from app.services.powertrain import resolve_powertrain, compatible_repairs
from app.services.maintenance_schedules import scheduled_replacements
from app.services.mileage_history import summarize_mileage
from app.services.maintenance_v2 import component_assessments, primary_forecast, recent_v2_services

MAX_DAYS = 90
MAX_MILES = 3000
ALIASES = {
    'Engine Oil and Filter': {'engine oil and filter', 'engine oil change', 'oil change', 'oil filter', 'oil and filter change'},
    'Engine Air Filter': {'engine air filter', 'engine air filter replacement'},
    'Cabin Air Filter': {'cabin air filter', 'cabin filter', 'cabin air filter replacement'},
    'Windshield Wiper Blades': {'windshield wiper blades', 'wiper blades', 'wiper blade', 'wipers'},
    'Brake Pads': {'brake pads', 'brake pad', 'brake pads replacement'},
    'Timing Belt': {'timing belt', 'timing belt replacement'},
    'Battery': {'battery', 'car battery', '12v battery', 'battery replacement'},
    'Spark Plugs': {'spark plugs', 'spark plug replacement', 'spark plugs replacement'},
    'Alternator': {'alternator', 'alternator replacement'},
    'Transmission Fluid Flush': {'transmission fluid flush', 'transmission fluid change', 'transmission fluid replacement'},
    'Suspension Struts': {'suspension struts', 'struts', 'strut replacement', 'struts replacement'},
}

def normalize(value):
    return re.sub(r'[^a-z0-9]+', ' ', str(value or '').lower()).strip()

# Only match whole part names; never match a substring such as battery cable.
ALIASES['Battery'].update({'new battery', 'replaced battery', 'low voltage battery', 'auxiliary battery'})
ALIASES['Spark Plugs'].add('spark plug')
ALIASES['Transmission Fluid Flush'].add('transmission fluid')
ALIASES['Suspension Struts'].update({'strut', 'suspension strut'})

def part_matches(value, part, fuzzy=False):
    value = normalize(value)
    aliases = ALIASES.get(part, set())
    if value in aliases:
        return True
    if not fuzzy or len(value) < 5:
        return False
    # One insertion, deletion, substitution or adjacent transposition only.
    def near(a, b):
        if len(a.split()) != len(b.split()) or abs(len(a)-len(b)) > 1:
            return False
        if len(a) == len(b):
            diff = [i for i in range(len(a)) if a[i] != b[i]]
            return len(diff) == 1 or (len(diff) == 2 and diff[1] == diff[0]+1 and a[diff[0]] == b[diff[1]] and a[diff[1]] == b[diff[0]])
        longer, shorter = (a,b) if len(a)>len(b) else (b,a)
        return any(longer[:i]+longer[i+1:] == shorter for i in range(len(longer)))
    candidates = {p for p, names in ALIASES.items() if any(near(value, a) for a in names if len(a)>=5)}
    return candidates == {part}

def mechanic_replaced(record, part):
    if record.get('source') != 'mechanic_service_request':
        return False
    # Notes are evidence of completed work; a requested title alone is not.
    notes = str(record.get('notes') or '').lower()
    for clause in re.split(r'[.;!\n]+', notes):
        clause = normalize(clause)
        if re.search(r'\b(no|not|never|needs?|recommend\w*|should|will|could|would|pending|declined|unable|planned|if|suspect\w*|but|however)\b', clause):
            continue
        # Accept explicit, whole-clause completed actions only.
        m = re.fullmatch(r'(?:we |i )?(?:replaced|installed|changed|flushed) (?:the |a |new |a new )?(.+)', clause)
        if m and part_matches(m.group(1), part, fuzzy=True):
            return True
        m = re.fullmatch(r'(.+?) (?:was |were )?(?:replaced|changed|flushed|installed)(?: successfully)?', clause)
        if m and part_matches(m.group(1), part, fuzzy=True):
            return True
    return False

def mileage(value):
    try:
        return max(0, int(value))
    except (ValueError, TypeError, OverflowError):
        return 0

def apply_history(snapshot, records, current_mileage, today=None):
    if snapshot is None:
        return None
    today = today or datetime.now(timezone.utc).date()
    records = list(records)
    valid = []
    for record in records:
        try:
            serviced = date.fromisoformat(record['service_date'])
            miles = int(record['mileage'])
        except (KeyError, TypeError, ValueError):
            continue
        if serviced <= today and miles >= 0:
            valid.append((record, serviced, miles))
    odometer = max([mileage(current_mileage), mileage(snapshot.get('mileage'))] + [m for _, _, m in valid])
    upcoming, recent = [], []
    for repair in snapshot.get('upcoming_repairs', []):
        part = repair.get('part')
        aliases = ALIASES.get(part, set())
        matches = []
        for record, serviced, miles in valid:
            if record.get('record_type') == 'part_replacement':
                match = part_matches(record.get('part_name'), part, fuzzy=True)
            else:
                match = mechanic_replaced(record, part) if record.get('source') == 'mechanic_service_request' else part == 'Transmission Fluid Flush' and normalize(record.get('title')) in aliases
            if match and 0 <= (today-serviced).days <= MAX_DAYS and 0 <= odometer-miles <= MAX_MILES:
                matches.append((serviced, miles))
        if matches:
            serviced, miles = max(matches)
            recent.append({'part': part, 'service_date': serviced.isoformat(), 'mileage': miles})
        else:
            upcoming.append(repair)
    return {**snapshot, 'upcoming_repairs': upcoming, 'recently_serviced': recent}

async def history_adjusted_prediction(database, vehicle, snapshot):
    if snapshot is None:
        return None
    powertrain = await resolve_powertrain(vehicle, database['vehicles'])
    snapshot = {**snapshot, 'upcoming_repairs': compatible_repairs(
        snapshot.get('upcoming_repairs', []), powertrain, ' '.join(str(vehicle.get(k) or '') for k in ('fuel_type', 'secondary_fuel_type')))}
    if powertrain != 'gasoline':
        snapshot['upcoming_repairs'] = [r for r in snapshot['upcoming_repairs']
                                        if r.get('part') != 'None expected soon']
    records = [record async for record in database['service_history'].find({
        'vehicle_id': str(vehicle['_id']), 'owner_id': vehicle['owner_id']
    })]
    result = apply_history(snapshot, records, vehicle.get('current_mileage'))
    today = datetime.now(timezone.utc).date()
    stats = summarize_mileage(vehicle, records, today=today).get('statistics') or {}
    v2 = component_assessments({**vehicle, 'powertrain': powertrain}, records, snapshot,
                               annual_miles=stats.get('projected_annual_miles'), today=today,
                               part_matches=part_matches, mechanic_replaced=mechanic_replaced)
    # The saved V1 snapshot remains untouched for benchmarking. All user-facing
    # endpoints receive the same live V2 list, recalculated from current history.
    return {**result, **primary_forecast(v2), 'powertrain': powertrain,
            'legacy_upcoming_repairs': result['upcoming_repairs'],
            'legacy_model_version': snapshot.get('model_version'),
            'recently_serviced': recent_v2_services(vehicle, snapshot, v2, today=today),
            'mileage': vehicle.get('current_mileage') if vehicle.get('current_mileage') is not None else snapshot.get('mileage'),
            'scheduled_replacements': scheduled_replacements(vehicle, records, today=today),
            'experimental_assessment': v2}
