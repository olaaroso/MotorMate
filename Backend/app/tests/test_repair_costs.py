from app.services.repair_costs import estimate_cost
from app.services.maintenance_v2 import applicable, component_assessments, primary_forecast
from datetime import date


def test_all_scored_parts_have_estimates():
    for pt in ('gasoline','diesel','hybrid','electric','unknown'):
        v = {'powertrain':pt, 'fuel_type':'Gasoline'}
        for part in applicable(v):
            e = estimate_cost(part,v)['cost_estimate']
            assert 0 < e['low'] <= e['high'] and e['currency']=='USD'
            assert e['source'].startswith('https://')


def test_highlander_override_and_rotors():
    v={'make':'Toyota','model':'Highlander','year':'2012','powertrain':'gasoline'}
    e=estimate_cost('Brake Pads',v)['cost_estimate']
    assert (e['low'],e['high'],e['scope'])==(327,384,'vehicle_reference')
    assert estimate_cost('Brake Pads',{**v,'powertrain':'hybrid'})['cost_estimate']['scope']=='us_reference'
    r=estimate_cost('Brake Rotors',v)['cost_estimate']
    assert (r['low'],r['high'])==(574,698)
    assert r['parts']=={'low':406,'high':452}
    assert r['labor']=={'low':168,'high':247}


def test_unknown_and_battery():
    assert estimate_cost('High-Voltage Battery',{})['cost_estimate'] is None
    assert estimate_cost('Low-voltage battery',{})==estimate_cost('Battery',{})


def test_costs_do_not_change_forecast_or_service_logic(monkeypatch):
    import app.services.maintenance_v2 as service
    monkeypatch.setattr(service,'scores',lambda x:.74)
    v={'powertrain':'electric','year':2020,'current_mileage':80000}
    result=primary_forecast(component_assessments(v,[],{},today=date(2026,12,10)))
    assert all(r['maintenance_score']==74 and r['cost_estimate'] for r in result['upcoming_repairs'])
    assert not any(r['part']=='High-Voltage Battery' for r in result['upcoming_repairs'])
