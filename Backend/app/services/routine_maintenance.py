"""Routine service reminders, independent of the experimental ML wear model."""
from calendar import monthrange
from datetime import date, datetime, timezone
import re

TESLA = 'https://www.tesla.com/support/vehicle-maintenance'
TOYOTA = 'https://www.manualowl.com/am/Toyota/2012-Highlander/Manual/5885?page=38'

TASKS = {
    'Tire Rotation': {'tire rotation', 'rotate tires', 'tires rotated'},
    'Brake Inspection': {'brake inspection', 'brakes inspected', 'inspect brakes'},
    'Engine Oil and Filter': {
        'oil change',
        'engine oil change',
        'engine oil and filter',
        'oil and filter change',
        'engine oil and filter change',
    },
    'Wheel Alignment': {'wheel alignment', 'alignment'},
    'Wheel Balancing': {'wheel balancing', 'tire balancing'},
    'Brake Fluid Change': {'brake fluid change', 'brake fluid replacement', 'brake fluid flush'},
    'Transmission Fluid Change': {
        'transmission fluid change',
        'transmission fluid replacement',
        'transmission fluid flush',
    },
    'Engine Coolant Change': {
        'engine coolant change',
        'engine coolant replacement',
        'coolant flush',
    },
    'General Inspection': {'general inspection', 'vehicle inspection', 'multipoint inspection'},
    'Brake Fluid Check': {'brake fluid check', 'brake fluid inspection'},
}

DEFAULT_INTERVALS = {
    'Engine Oil and Filter': (
        5000,
        6,
        None,
        'Standard interval; verify synthetic oil or severe-duty intervals in your owner’s manual.',
    ),
    'Tire Rotation': (
        6000,
        6,
        None,
        'Rotate tires periodically to promote even tread wear.',
    ),
    'Brake Inspection': (
        10000,
        12,
        None,
        'Inspect brake pads, rotors, and fluid condition.',
    ),
    'Brake Fluid Change': (
        None,
        24,
        None,
        'Brake fluid absorbs moisture over time; flush per manufacturer schedule.',
    ),
    'Wheel Alignment': (
        12000,
        12,
        None,
        'Check alignment annually or after hitting major potholes or curbs.',
    ),
    'Transmission Fluid Change': (
        60000,
        60,
        None,
        'Service transmission fluid per manufacturer schedule.',
    ),
    'Engine Coolant Change': (
        60000,
        60,
        None,
        'Replace coolant per factory interval to protect cooling components.',
    ),
    'General Inspection': (
        10000,
        12,
        None,
        'Multi-point safety and fluid check.',
    ),
}


def norm(value):
    return re.sub(r'[^a-z0-9]+', ' ', str(value or '').lower()).strip()


def integer(value):
    try:
        n = int(value)
        return n if n >= 0 else None
    except (TypeError, ValueError, OverflowError):
        return None


def service_matches(record, task):
    # A mechanic's requested title is not evidence of work performed. Accept only
    # explicit completed notes, never a generic inspection as a replacement.
    aliases = TASKS[task]
    if record.get('source') == 'mechanic_service_request':
        for clause in re.split(r'[.;!\n]+', str(record.get('notes') or '')):
            clause = norm(clause)
            if re.search(
                    r'\b(no|not|never|needs?|recommend\w*|should|will|could|would|pending|declined|unable|planned|if|suspect\w*|but|however)\b',
                    clause,
            ):
                continue
            if clause in {'performed ' + a for a in aliases} | {
                'completed ' + a for a in aliases
            } | {a + ' completed' for a in aliases}:
                return True
            if task == 'Tire Rotation' and clause in {
                'rotated tires',
                'rotated the tires',
                'tires rotated',
            }:
                return True
            if task == 'Brake Inspection' and clause in {
                'inspected brakes',
                'inspected the brakes',
                'brakes inspected',
            }:
                return True
            if task == 'Engine Oil and Filter' and clause in {
                'changed engine oil and filter',
                'changed oil and filter',
                'replaced engine oil and filter',
            }:
                return True
        return False
    if record.get('record_type') == 'maintenance':
        return norm(record.get('title')) in aliases
    # Only a confirmed oil/filter replacement counts as the corresponding service.
    return (
            task == 'Engine Oil and Filter'
            and record.get('record_type') == 'part_replacement'
            and norm(record.get('part_name'))
            in {'engine oil and filter', 'oil and filter', 'oil change'}
    )


def last_service(task, records, today, odometer, corrections):
    found = []
    for record in records:
        if not service_matches(record, task):
            continue
        try:
            done = date.fromisoformat(record['service_date'])
        except (KeyError, TypeError, ValueError):
            continue
        if done > today:
            continue
        miles = integer(record.get('mileage'))
        if (
                (record.get('source') == 'mechanic_service_request' and not record.get('mileage_observed'))
                or miles == 0
                or odometer is None
                or (miles is not None and miles > odometer)
                or any(c >= done.isoformat() for c in corrections)
        ):
            miles = None
        found.append((done, miles))
    if not found:
        return None, None
    latest = max(d for d, _ in found)
    known = {m for d, m in found if d == latest and m is not None}
    return latest, next(iter(known)) if len(known) == 1 else None


def plus_months(day, months):
    offset = day.month - 1 + months
    year, month = day.year + offset // 12, offset % 12 + 1
    return date(year, month, min(day.day, monthrange(year, month)[1]))


def routine_reminders(vehicle, records, today=None):
    today = today or datetime.now(timezone.utc).date()
    records = list(records)
    make, model = (str(vehicle.get(k) or '').strip().lower() for k in ('make', 'model'))
    year = integer(vehicle.get('year'))
    powertrain = vehicle.get('powertrain')
    odo = integer(vehicle.get('current_mileage'))
    corrections = [
        str(r.get('recorded_at', ''))[:10]
        for r in vehicle.get('mileage_history') or []
        if r.get('source') == 'correction'
    ]

    rules = {}
    if powertrain in ('gasoline', 'diesel', 'hybrid'):
        rules['Engine Oil and Filter'] = DEFAULT_INTERVALS['Engine Oil and Filter']
        rules['Transmission Fluid Change'] = DEFAULT_INTERVALS['Transmission Fluid Change']
        rules['Engine Coolant Change'] = DEFAULT_INTERVALS['Engine Coolant Change']
    rules['Tire Rotation'] = DEFAULT_INTERVALS['Tire Rotation']
    rules['Brake Inspection'] = DEFAULT_INTERVALS['Brake Inspection']
    rules['Brake Fluid Change'] = DEFAULT_INTERVALS['Brake Fluid Change']
    rules['Wheel Alignment'] = DEFAULT_INTERVALS['Wheel Alignment']
    rules['General Inspection'] = DEFAULT_INTERVALS['General Inspection']

    if make == 'tesla' and model in ('model 3', 'model y', 'model s', 'model x') and powertrain == 'electric':
        rules['Tire Rotation'] = (
            6250,
            None,
            TESLA,
            'Check tire fitment; rotate earlier if tread wear differs by 2/32 inch.',
        )
    if make == 'toyota' and model == 'highlander' and year == 2012 and powertrain == 'gasoline':
        for task in ('Tire Rotation', 'Brake Inspection'):
            rules[task] = (
                5000,
                6,
                TOYOTA,
                'Follow the owner’s guide for applicable service conditions.',
            )

    tasks = [
        'Engine Oil and Filter',
        'Tire Rotation',
        'Brake Inspection',
        'Brake Fluid Change',
        'Wheel Alignment',
        'Wheel Balancing',
        'Brake Fluid Check',
        'General Inspection',
        'Transmission Fluid Change',
        'Engine Coolant Change',
    ]
    if powertrain == 'electric':
        tasks = [
            t
            for t in tasks
            if t not in ('Engine Oil and Filter', 'Transmission Fluid Change', 'Engine Coolant Change')
        ]

    out = []
    for task in tasks:
        done, miles = last_service(task, records, today, odo, corrections)
        rule = rules.get(task)
        if not done and not rule:
            continue
        status, source, due_miles, due_date = 'interval_unknown', None, None, None
        if rule:
            interval, months, source, extra = rule
            if not done:
                status = 'history_unknown'
                detail = 'Log when this service was last done to set your next reminder.'
            else:
                due_miles = miles + interval if (miles is not None and interval is not None) else None
                due_date = plus_months(done, months) if months else None
                due = (due_miles is not None and odo is not None and odo >= due_miles) or (
                        due_date is not None and today >= due_date
                )
                status = 'due' if due else 'upcoming'
                targets = []
                if due_miles is not None:
                    targets.append(f'{due_miles:,.0f} miles')
                if due_date is not None:
                    targets.append(due_date.isoformat())
                target_label = ' or '.join(targets) if targets else 'next interval'
                detail = f'Next target: {target_label}' + (
                    ' (whichever comes first).' if len(targets) > 1 else '.'
                )
            interval_parts = []
            if interval:
                interval_parts.append(f'{interval:,} miles')
            if months:
                interval_parts.append(f'{months} months')
            if interval_parts:
                detail += f" Recommended interval: {' / '.join(interval_parts)}. {extra}"
        else:
            detail = 'Recorded service; follow the model-specific owner’s manual for the next interval.'

        out.append({
            'part': task,
            'status': status,
            'detail': detail,
            'last_service': done.isoformat() if done else None,
            'source': source,
            'last_service_mileage': miles,
            'due_mileage': due_miles,
            'due_date': due_date.isoformat() if due_date else None,
        })
    return out