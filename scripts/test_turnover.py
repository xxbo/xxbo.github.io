import json
import unittest
from data_health import DataInvalid
from market_turnover import parse_turnover, validate_turnover


def payload(code, today_pts, prev_pts, today='20261202', prev='20261201'):
    return json.dumps({
        'data': {
            code: {
                'data': [
                    {'date': today, 'data': today_pts},
                    {'date': prev, 'data': prev_pts},
                ]
            }
        }
    }).encode('utf-8')


class TurnoverTests(unittest.TestCase):
    def test_intraday_same_minute_alignment_and_comparison(self):
        sh = payload('sh000001', ['0930 3650 100 7000000000', '1030 3655 200 350000000000', '1031 3656 210 355000000000'],
                     ['0930 3640 100 8000000000', '1030 3642 200 400000000000', '1500 3653 500 880000000000'])
        sz = payload('sz399001', ['0930 11000 100 9000000000', '1030 11015 200 450000000000'],
                     ['0930 10980 100 9500000000', '1030 10990 200 500000000000', '1500 11010 500 1020000000000'])
        rows = parse_turnover(sh, sz, '腾讯财经', '2026-12-02T02:32:00+00:00')
        clean, issues = validate_turnover(rows, '2026-12-02T02:32:00+00:00')
        self.assertEqual(issues, [])
        row = clean[0]
        # Aligned at 10:30 (min of 10:31 and 10:30)
        self.assertEqual(row['time'], '10:30')
        self.assertFalse(row['closed'])
        self.assertEqual(row['sh_total'], 350000000000)
        self.assertEqual(row['sz_total'], 450000000000)
        self.assertEqual(row['total'], 800000000000)
        self.assertEqual(row['previous_same_time'], 900000000000)
        self.assertEqual(row['previous_total'], 1900000000000)
        self.assertEqual(row['delta'], -100000000000)
        self.assertAlmostEqual(row['delta_pct'], -11.1111, places=3)

    def test_after_close_compares_against_full_yesterday(self):
        sh = payload('sh000001', ['0930 3650 100 7000000000', '1500 3660 550 950000000000'],
                     ['0930 3640 100 8000000000', '1500 3653 500 850000000000'])
        sz = payload('sz399001', ['0930 11000 100 9000000000', '1500 11020 600 1150000000000'],
                     ['0930 10980 100 9500000000', '1500 11010 500 1050000000000'])
        row = parse_turnover(sh, sz, '腾讯财经', '2026-12-02T07:10:00+00:00')[0]
        self.assertTrue(row['closed'])
        self.assertEqual(row['total'], 2100000000000)
        self.assertEqual(row['previous_same_time'], 1900000000000)
        self.assertEqual(row['previous_total'], 1900000000000)
        self.assertEqual(row['delta'], 200000000000)

    def test_rejects_rollback_and_future_timestamps(self):
        sh = payload('sh000001', ['1030 3655 200 350000000000'], ['1500 3653 500 880000000000'])
        sz = payload('sz399001', ['1030 11015 200 450000000000'], ['1500 11010 500 1020000000000'])
        rows = parse_turnover(sh, sz, '腾讯财经', '2026-12-02T02:32:00+00:00')
        with self.assertRaises(DataInvalid):
            validate_turnover(rows, '2026-12-02T02:32:00+00:00', {'quote_at': '2026-12-02T10:35:00+08:00'})
        with self.assertRaises(DataInvalid):
            validate_turnover(rows, '2026-12-02T02:00:00+00:00')


if __name__ == '__main__':
    unittest.main()
