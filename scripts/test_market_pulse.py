import json
import sys
import pathlib
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import market_pulse as mp
from data_health import DataInvalid

NOW = '2026-12-14T06:30:00+00:00'


def _make_qt(code, name, price, prev_close, iopv=None, prem=None, nav=None, clock='20261214143000'):
    f = [''] * 85
    f[1] = name
    f[2] = code
    f[3] = str(price)
    f[4] = str(prev_close)
    f[30] = clock
    f[31] = f'{price - prev_close:.4f}'
    f[32] = f'{(price / prev_close - 1) * 100:.2f}'
    if prem is not None:
        f[77] = str(prem)
    if iopv is not None:
        f[78] = str(iopv)
    if nav is not None:
        f[81] = str(nav)
    return f


class MarketPulseTest(unittest.TestCase):
    def test_breadth_with_exact_sina_median_and_bucket_fallback(self):
        cls_payload = json.dumps({
            'code': 200,
            'data': {
                'up_down_dis': {
                    'rise_num': 3200,
                    'fall_num': 1800,
                    'flat_num': 150,
                    'suspend_num': 5,
                    'up_num': 45,
                    'down_num': 12,
                    'average_rise': 0.0062,
                    'down_10': 20, 'down_8': 30, 'down_6': 100, 'down_4': 250, 'down_2': 1400,
                    'up_2': 2200, 'up_4': 650, 'up_6': 200, 'up_8': 80, 'up_10': 70,
                }
            }
        }).encode('utf-8')

        def mock_req(url):
            if 'x-quote.cls.cn' in url:
                return cls_payload
            if 'getHQNodeStockCount' in url:
                return b'"5155"'
            if 'getHQNodeData' in url:
                rows = [{'code': f'{600000+i}', 'changepercent': 0.54} for i in range(80)]
                return json.dumps(rows).encode('utf-8')
            raise RuntimeError('unexpected ' + url)

        rows, _ = mp.validate_breadth(mp.collect_cls_breadth(mock_req, NOW), NOW)
        self.assertEqual(rows[0]['up_count'], 3200)
        self.assertEqual(rows[0]['down_count'], 1800)
        self.assertEqual(rows[0]['limit_up_count'], 45)
        self.assertEqual(rows[0]['limit_down_count'], 12)
        self.assertEqual(rows[0]['median_change_pct'], 0.54)
        self.assertEqual(rows[0]['median_method'], 'exact_middle')

        # Fallback to CLS bucket interpolation if Sina fails
        def cls_only_req(url):
            if 'x-quote.cls.cn' in url:
                return cls_payload
            raise TimeoutError('sina timeout')

        fb_rows, _ = mp.validate_breadth(mp.collect_cls_breadth(cls_only_req, NOW), NOW)
        self.assertEqual(fb_rows[0]['median_method'], 'bucket_interpolated')
        self.assertGreater(fb_rows[0]['median_change_pct'], 0.0)
        self.assertLess(fb_rows[0]['median_change_pct'], 2.0)

        # 09:00-09:25 pre-open reset carries over prior session cleanly without error
        pre_open_cls = json.dumps({'code': 200, 'data': {'up_down_dis': {'status': False}}}).encode('utf-8')
        carried, _ = mp.validate_breadth(mp.collect_cls_breadth(lambda _u: pre_open_cls, NOW, rows[0]), NOW)
        self.assertTrue(carried[0]['pre_open'])
        self.assertEqual(carried[0]['up_count'], 3200)
        self.assertEqual(carried[0]['median_change_pct'], 0.54)

        # Cold-start backup breadth via Tencent board counters + Eastmoney limit pools
        def backup_req(url):
            if 'qt.gtimg.cn' in url:
                return (
                    'v_bkqtRank_A_sh="Rank_A_sh~Rank_A_sh~1541~64~713~2318~100~-0.61~-0.602~1~1~sh1~sh2";\n'
                    'v_bkqtRank_A_sz="Rank_A_sz~Rank_A_sz~1909~95~901~2905~53~0.20~0.386~1~1~sz1~sz2";'
                ).encode('gbk')
            if 'fqkline' in url:
                return json.dumps({'data': {'sh000001': {'day': [['2026-12-14', '3600', '3632', '3640', '3595', '100']]}}}).encode('utf-8')
            if 'getTopicZTPool' in url:
                return json.dumps({'rc': 0, 'data': {'tc': 50}}).encode('utf-8')
            if 'getTopicDTPool' in url:
                return json.dumps({'rc': 0, 'data': {'tc': 6}}).encode('utf-8')
            if 'getHQNodeStockCount' in url:
                return b'"5581"'
            if 'getHQNodeData' in url:
                return json.dumps([{'code': '600000', 'trade': '0.000', 'changepercent': '0.000'}] * 80).encode('utf-8')
            if 'getBoardRankList' in url:
                return json.dumps({'code': 0, 'data': {'rank_list': [{'code': 'sz300001', 'zdf': '0.00'}]}}).encode('utf-8')
            raise RuntimeError('unexpected ' + url)

        bk_rows, _ = mp.validate_breadth(mp.collect_backup_breadth(backup_req, NOW), NOW)
        self.assertEqual(bk_rows[0]['up_count'], 3450)
        self.assertEqual(bk_rows[0]['down_count'], 1614)
        self.assertEqual(bk_rows[0]['limit_up_count'], 50)
        self.assertEqual(bk_rows[0]['limit_down_count'], 6)
        self.assertEqual(bk_rows[0]['median_method'], 'pre_open_pending')
        self.assertTrue(bk_rows[0]['pre_open'])


    def test_southbound_realtime_and_settled_fallback(self):
        kamt_json = json.dumps({
            'data': {
                'sh2hk': {'date2': '2026-12-14', 'netBuyAmt': 250000.0, 'buySellAmt': 3000000.0},
                'sz2hk': {'date2': '2026-12-14', 'netBuyAmt': 125000.0, 'buySellAmt': 2000000.0},
            }
        })
        rows, _ = mp.validate_southbound(mp._parse_em_kamt(kamt_json, '东方财富沪深港通', NOW), NOW)
        self.assertEqual(rows[0]['net_inflow_yi'], 37.5)
        self.assertTrue(rows[0]['realtime'])

        # Reject pre-open all-zero turnover
        zero_json = json.dumps({
            'data': {
                'sh2hk': {'date2': '2026-12-14', 'netBuyAmt': 0.0, 'buySellAmt': 0.0},
                'sz2hk': {'date2': '2026-12-14', 'netBuyAmt': 0.0, 'buySellAmt': 0.0},
            }
        })
        with self.assertRaises(ValueError):
            mp._parse_em_kamt(zero_json, '东方财富沪深港通', NOW)

    def test_margin_balance_delta(self):
        payload = json.dumps({
            'result': {
                'data': [
                    {'DIM_DATE': '2026-12-11 00:00:00', 'RZRQYE': 2220000000000, 'RZYE': 2190000000000, 'RQYE': 30000000000},
                    {'DIM_DATE': '2026-12-10 00:00:00', 'RZRQYE': 2200000000000, 'RZYE': 2171000000000, 'RQYE': 29000000000},
                ]
            }
        }).encode('utf-8')
        rows, _ = mp.validate_margin(mp.collect_margin_balance(lambda _u: payload, NOW), NOW)
        self.assertEqual(rows[0]['date'], '2026-12-11')
        self.assertEqual(rows[0]['delta_yi'], 200.0)

    def test_etf_momentum_descending_sort_and_cross_border_iopv(self):
        # Assign distinct 20d returns across the 6 core ETFs
        configs = {
            'sh588200': (1.10, 1.00, 1.098, 0.18),   # +10%
            'sz159915': (2.06, 2.00, 2.061, -0.05),  # +3%
            'sz159740': (0.48, 0.50, 0.482, -0.41),  # -4% (cross-border)
            'sh518880': (7.56, 7.00, 7.555, 0.07),   # +8%
            'sh515180': (1.30, 1.30, 1.301, -0.08),  # 0%
            'sz159632': (2.30, 2.20, 2.000, 15.00),  # +4.55% (cross-border high premium)
        }

        def fake_etf_req(url):
            for sym, (price, base20, iopv, prem) in configs.items():
                if sym in url:
                    days = [[f'2026-11-{i+1:02d}', str(base20), str(base20), str(base20), str(base20), '100'] for i in range(24)]
                    days.append(['2026-12-14', str(price), str(price), str(price), str(price), '120'])
                    qt = _make_qt(sym[2:], sym, price, base20, iopv=iopv, prem=prem, nav=iopv)
                    return json.dumps({'data': {sym: {'day': days, 'qt': {sym: qt}}}}).encode('utf-8')
            raise RuntimeError(url)

        rows, _ = mp.validate_etf_momentum(mp.collect_etf_momentum(fake_etf_req, NOW), NOW)
        self.assertEqual([r['code'] for r in rows], ['588200', '518880', '159632', '159915', '515180', '159740'])
        self.assertTrue(rows[0]['above_ma20'])
        self.assertFalse(rows[-1]['above_ma20'])
        nasdaq = next(r for r in rows if r['code'] == '159632')
        self.assertTrue(nasdaq['cross_border'])
        self.assertEqual(nasdaq['iopv_premium_pct'], 15.0)

        # Missing IOPV on cross-border ETF must be rejected
        bad = [dict(r) for r in rows]
        for r in bad:
            if r['code'] == '159740':
                r['iopv'] = None
                r['iopv_premium_pct'] = None
        with self.assertRaises(DataInvalid):
            mp.validate_etf_momentum(bad, NOW)


if __name__ == '__main__':
    unittest.main()
