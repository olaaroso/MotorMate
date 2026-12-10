from datetime import date
from app.services.routine_maintenance import routine_reminders, service_matches

TODAY = date(2026,12,10)
def car(**kw): return {'make':'Toyota','model':'Highlander','year':2012,'powertrain':'gasoline','current_mileage':80000,**kw}
def rec(title, miles=75000, day='2026-11-10', **kw): return {'record_type':'maintenance','title':title,'mileage':miles,'service_date':day,**kw}
def item(vehicle, records, name): return next(x for x in routine_reminders(vehicle,records,TODAY) if x['part']==name)
def test_due_rotation_and_reset():
    assert item(car(),[rec('Tire Rotation')],'Tire Rotation')['status']=='due'
    result=item(car(),[rec('Tire Rotation'),rec('Tire Rotation',80000,'2026-12-10')],'Tire Rotation')
    assert result['status']=='upcoming' and result['due_mileage']==85000

def test_time_due():
    assert item(car(),[rec('Brake Inspection',79000,'2026-06-10')],'Brake Inspection')['status']=='due'

def test_future_and_unknown():
    assert item(car(),[rec('Tire Rotation',80000,'2026-12-11')],'Tire Rotation')['status']=='history_unknown'
    assert item(car(year=2013),[rec('Tire Rotation')],'Tire Rotation')['status']=='interval_unknown'

def test_ev_rotation_only():
    v=car(make='Tesla',model='Model 3',year=2022,powertrain='electric')
    r=item(v,[rec('Tire Rotation',73750)],'Tire Rotation')
    assert r['status']=='due' and r['due_mileage']==80000
    assert not any(x['part']=='Engine Oil and Filter' for x in routine_reminders(v,[rec('Oil Change')],TODAY))

def test_inspection_is_not_replacement():
    assert not service_matches(rec('Brake Inspection'),'Tire Rotation')
    assert not service_matches(rec('Tire Rotation',record_type='part_replacement',part_name='Tires'),'Tire Rotation')
    assert not service_matches(rec('Tire Rotation',source='mechanic_service_request',notes='recommend tire rotation'),'Tire Rotation')
    assert service_matches(rec('Tire Rotation',source='mechanic_service_request',notes='Completed tire rotation'),'Tire Rotation')

def test_corrections_and_oil():
    v=car(mileage_history=[{'source':'correction','recorded_at':'2026-12-01'}])
    assert item(v,[rec('Tire Rotation')],'Tire Rotation')['due_mileage'] is None
    r=item(car(),[rec('Oil Change')],'Engine Oil and Filter')
    assert r['last_service']=='2026-11-10' and r['status']=='interval_unknown'
