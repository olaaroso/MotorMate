from datetime import date
from app.services.maintenance_schedules import scheduled_replacements
from app.services.powertrain import compatible_repairs

def test_model3_unknown_history():
    items = scheduled_replacements({'make':'Tesla','model':'Model 3'}, [], date(2026,12,8))
    assert len(items) == 2
    assert all(x['status']=='history_unknown' for x in items)

def test_recent_filter_replacement():
    items = scheduled_replacements({'make':'Tesla','model':'Model 3'}, [{'record_type':'part_replacement','part_name':'Cabin Air Filter','service_date':'2026-10-01'}], date(2026,12,8))
    assert [x['part'] for x in items] == ['Windshield Wiper Blades']

def test_other_make_no_invented_interval():
    items = scheduled_replacements({'make':'Toyota','model':'Prius'}, [], date(2026,12,8))
    assert all(x['status']=='interval_unknown' for x in items)

def test_hybrid_spark_plugs_require_gasoline():
    parts = [{'part':'Spark Plugs'},{'part':'Timing Belt'},{'part':'Brake Pads'}]
    assert compatible_repairs(parts,'hybrid','Electric') == [{'part':'Brake Pads'}]
    assert compatible_repairs(parts,'hybrid','Electric Gasoline') == [{'part':'Spark Plugs'},{'part':'Brake Pads'}]
