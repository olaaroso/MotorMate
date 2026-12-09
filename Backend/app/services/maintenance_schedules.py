"""Replacement schedules, separate from failure predictions."""
from datetime import date

TESLA_SOURCE = "https://www.tesla.com/support/vehicle-maintenance"

def scheduled_replacements(vehicle, records, today=None):
    from app.services.maintenance_history import part_matches, mechanic_replaced
    today = today or date.today()
    make = str(vehicle.get('make') or '').strip().lower()
    model = str(vehicle.get('model') or '').strip().lower()
    # Only publish numeric intervals verified for this model family.
    rules = {'Cabin Air Filter': 2, 'Windshield Wiper Blades': 1} if make == 'tesla' and model == 'model 3' else {}
    result = []
    for part in ('Cabin Air Filter', 'Windshield Wiper Blades'):
        years = rules.get(part)
        dates = []
        for record in records:
            if not (record.get('record_type') == 'part_replacement' and part_matches(record.get('part_name'), part, fuzzy=True) or mechanic_replaced(record, part)):
                continue
            try:
                done = date.fromisoformat(record['service_date'])
            except (KeyError, ValueError, TypeError):
                continue
            if done <= today:
                dates.append(done)
        last = max(dates) if dates else None
        if years and last:
            try:
                due = last.replace(year=last.year + years)
            except ValueError:
                due = last.replace(year=last.year + years, day=28)
            if today < due:
                continue
            detail = f'Replacement due {due.isoformat()} based on recorded service.'
            status = 'due'
        elif years:
            detail = f'Replace every {years} year(s). Last replacement is not recorded; confirm before replacing.'
            status = 'history_unknown'
        else:
            # Do not claim a universal interval or a due date for an unverified model.
            detail = 'Replacement interval varies by vehicle. Follow your owner’s manual.'
            status = 'interval_unknown'
        result.append({'part': part, 'status': status, 'detail': detail, 'last_service': last.isoformat() if last else None, 'source': TESLA_SOURCE if years else None})
    return result
