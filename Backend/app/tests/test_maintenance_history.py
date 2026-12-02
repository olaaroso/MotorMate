import unittest
from datetime import date
from app.services.maintenance_history import apply_history

class HistoryTests(unittest.TestCase):
    def test_overlay(self):
        snapshot = {'mileage': 85000, 'upcoming_repairs': [{'part':'Battery','probability':.9}, {'part':'Brake Pads','probability':.8}]}
        record = {'record_type':'part_replacement','part_name':'Car battery','service_date':'2026-12-01','mileage':85000}
        today = date(2026,12,1)
        def run(records, miles=85000, day=today):
            return apply_history(snapshot, records, miles, day)
        self.assertEqual([r['part'] for r in run([record])['upcoming_repairs']], ['Brake Pads'])
        self.assertEqual(run([record])['recently_serviced'][0]['part'], 'Battery')
        self.assertEqual(run([])['upcoming_repairs'], snapshot['upcoming_repairs'])
        self.assertEqual(run([record], 88001)['upcoming_repairs'], snapshot['upcoming_repairs'])
        self.assertEqual(run([record], day=date(2027,3,3))['upcoming_repairs'], snapshot['upcoming_repairs'])
        self.assertEqual(run([{**record,'service_date':'2026-12-02'}])['upcoming_repairs'], snapshot['upcoming_repairs'])
        self.assertEqual(run([{**record,'part_name':'battery cable'}])['upcoming_repairs'], snapshot['upcoming_repairs'])
        self.assertEqual(run([{**record,'record_type':'maintenance'}])['upcoming_repairs'], snapshot['upcoming_repairs'])
        self.assertEqual(len(snapshot['upcoming_repairs']), 2)
        self.assertIsNone(apply_history(None, [], 0))
