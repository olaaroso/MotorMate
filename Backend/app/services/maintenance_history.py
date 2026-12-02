"""Conservative service-history overlay; does not modify ML probabilities."""
from datetime import date, datetime, timezone
import re

MAX_DAYS = 90
MAX_MILES = 3000
ALIASES = {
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
                match = normalize(record.get('part_name')) in aliases
            else:
                match = part == 'Transmission Fluid Flush' and normalize(record.get('title')) in aliases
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
    records = [record async for record in database['service_history'].find({
        'vehicle_id': str(vehicle['_id']), 'owner_id': vehicle['owner_id']
    })]
    return apply_history(snapshot, records, vehicle.get('current_mileage'))
