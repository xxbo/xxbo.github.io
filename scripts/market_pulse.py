"""Collect A-share market breadth, median return, southbound capital flow, margin balance, and core ETF 20d momentum + IOPV."""
import datetime as dt
import json
import math
from zoneinfo import ZoneInfo
from data_health import DataInvalid

SH_TZ = ZoneInfo('Asia/Shanghai')

CORE_ETFS = (
    {'id': 'sh588200', 'code': '588200', 'name': '科创芯片ETF', 'cross_border': False},
    {'id': 'sz159915', 'code': '159915', 'name': '创业板ETF', 'cross_border': False},
    {'id': 'sz159740', 'code': '159740', 'name': '恒生科技ETF', 'cross_border': True, 'underlying': '恒生科技'},
    {'id': 'sh518880', 'code': '518880', 'name': '黄金ETF', 'cross_border': False},
    {'id': 'sh515180', 'code': '515180', 'name': '红利ETF', 'cross_border': False},
    {'id': 'sz159632', 'code': '159632', 'name': '纳斯达克ETF', 'cross_border': True, 'underlying': '纳斯达克'},
)


def _num(val):
    if isinstance(val, bool) or val is None:
        return None
    try:
        f = float(val)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _int_non_neg(val):
    f = _num(val)
    if f is None or f < 0:
        return None
    return int(round(f))


def interpolate_cls_median(dis):
    """Fallback median estimation from CLS 11-bucket A-share return distribution."""
    buckets = [
        (-11.0, -10.0, _int_non_neg(dis.get('down_10')) or 0),
        (-10.0, -8.0, _int_non_neg(dis.get('down_8')) or 0),
        (-8.0, -6.0, _int_non_neg(dis.get('down_6')) or 0),
        (-6.0, -4.0, _int_non_neg(dis.get('down_4')) or 0),
        (-4.0, -2.0, _int_non_neg(dis.get('down_2')) or 0),
        # CLS down_2 is (-2%, 0%), fall_num is total down; adjust (-2%, 0%) so sum matches fall_num if needed
    ]
    d10 = _int_non_neg(dis.get('down_10')) or 0
    d8 = _int_non_neg(dis.get('down_8')) or 0
    d6 = _int_non_neg(dis.get('down_6')) or 0
    d4 = _int_non_neg(dis.get('down_4')) or 0
    d2 = _int_non_neg(dis.get('down_2')) or 0
    flat = _int_non_neg(dis.get('flat_num')) or 0
    u2 = _int_non_neg(dis.get('up_2')) or 0
    u4 = _int_non_neg(dis.get('up_4')) or 0
    u6 = _int_non_neg(dis.get('up_6')) or 0
    u8 = _int_non_neg(dis.get('up_8')) or 0
    u10 = _int_non_neg(dis.get('up_10')) or 0
    ordered = [
        (-10.5, -10.0, d10),
        (-10.0, -8.0, d8),
        (-8.0, -6.0, d6),
        (-6.0, -4.0, d4),
        (-4.0, -2.0, 0),
        (-2.0, -0.001, d2),
        (0.0, 0.0, flat),
        (0.001, 2.0, u2),
        (2.0, 4.0, u4),
        (4.0, 6.0, u6),
        (6.0, 8.0, u8),
        (8.0, 10.0, 0),
        (10.0, 10.5, u10),
    ]
    # Note: In CLS up_down_dis, down_2 is (-2%, 0%), down_4 is [-4%, -2%], down_6 is [-6%, -4%], down_8 is [-8%, -6%], down_10 is <= -8% or <= -10%
    # Check sum: d10+d8+d6+d4+d2 == fall_num and u2+u4+u6+u8+u10 == rise_num!
    ordered = [
        (-10.0, -8.0, d10),
        (-8.0, -6.0, d8),
        (-6.0, -4.0, d6),
        (-4.0, -2.0, d4),
        (-2.0, 0.0, d2),
        (0.0, 0.0, flat),
        (0.0, 2.0, u2),
        (2.0, 4.0, u4),
        (4.0, 6.0, u6),
        (6.0, 8.0, u8),
        (8.0, 10.0, u10),
    ]
    total = sum(c for _, _, c in ordered)
    if total < 1000:
        return None
    half = total / 2.0
    cum = 0.0
    for low, high, count in ordered:
        if count <= 0:
            continue
        if cum + count >= half:
            if low == high:
                return 0.0
            frac = (half - cum) / count
            return round(low + frac * (high - low), 2)
        cum += count
    return None


def fetch_sina_exact_median(request, suspended_count=0):
    """Fetch exact median change_pct across all A-shares via Sina sorted middle page (2 lightweight requests)."""
    cnt_raw = request('https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeStockCount?node=hs_a').decode('utf-8', errors='replace')
    total = int(json.loads(cnt_raw.strip()))
    if total < 3000 or total > 10000:
        raise ValueError(f'新浪 A 股总数异常: {total}')
    active_total = max(1000, total - max(0, int(suspended_count or 0)))
    page_size = 80
    mid_idx = active_total // 2
    mid_page = (mid_idx // page_size) + 1
    offset = mid_idx % page_size
    page_url = (
        'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/'
        f'Market_Center.getHQNodeData?page={mid_page}&num={page_size}&sort=changepercent&asc=1&node=hs_a&symbol=&_s_r_a=page'
    )
    rows = json.loads(request(page_url).decode('utf-8', errors='replace'))
    if not isinstance(rows, list) or len(rows) <= offset:
        raise ValueError('新浪中位页返回条目不足')
    if 'trade' in rows[offset] and (_num(rows[offset].get('trade')) or 0) <= 0 and (_num(rows[0].get('trade')) or 0) <= 0:
        raise ValueError('新浪盘前集合竞价尚未撮合')
    pct = _num(rows[offset].get('changepercent'))
    if pct is None or abs(pct) > 35:
        raise ValueError('新浪中位数数值无效')
    if active_total % 2 == 0 and offset > 0:
        prev_pct = _num(rows[offset - 1].get('changepercent'))
        if prev_pct is not None and abs(prev_pct) <= 35:
            pct = (pct + prev_pct) / 2.0
    return round(pct, 2)


def _strip_pulse_meta(row):
    return {k: v for k, v in (row or {}).items() if k not in ('feed_id', 'adapter', 'data_state', 'status')}


def collect_cls_breadth(request, now, previous_breadth=None):
    raw = request('https://x-quote.cls.cn/quote/index/home?app=CailianpressWeb&os=web&sv=8.4.6').decode('utf-8', errors='replace')
    obj = json.loads(raw)
    dis = (obj.get('data') or {}).get('up_down_dis') or {}
    if dis.get('status') is False:
        if (
            isinstance(previous_breadth, dict)
            and isinstance(previous_breadth.get('up_count'), int)
            and (previous_breadth.get('total_active') or 0) >= 3000
            and _num(previous_breadth.get('median_change_pct')) is not None
        ):
            carried = _strip_pulse_meta(previous_breadth)
            carried['pre_open'] = True
            carried['fetched_at'] = now
            return [carried]
        raise ValueError('盘前集合竞价重置窗口（09:00-09:25），切换备用源')
    up_count = _int_non_neg(dis.get('rise_num'))
    down_count = _int_non_neg(dis.get('fall_num'))
    flat_count = _int_non_neg(dis.get('flat_num'))
    limit_up = _int_non_neg(dis.get('up_num'))
    limit_down = _int_non_neg(dis.get('down_num'))
    suspended = _int_non_neg(dis.get('suspend_num')) or 0
    if None in (up_count, down_count, flat_count, limit_up, limit_down):
        raise ValueError('财联社盘面涨跌分布字段缺失')
    total_active = up_count + down_count + flat_count
    if total_active < 3000:
        raise ValueError(f'全市场活跃家数过少: {total_active}')
    avg_rise = _num(dis.get('average_rise'))
    avg_pct = round(avg_rise * 100, 2) if avg_rise is not None else None

    median_pct = None
    median_method = 'exact_middle'
    source_label = '财联社盘面 + 新浪A股中位数'
    try:
        median_pct = fetch_sina_exact_median(request, suspended)
    except Exception:
        median_pct = interpolate_cls_median(dis)
        median_method = 'bucket_interpolated'
        source_label = '财联社盘面涨跌分布'
    if median_pct is None:
        raise ValueError('无法计算全市场涨跌幅中位数')

    today_sh = dt.datetime.fromisoformat(str(now).replace('Z', '+00:00')).astimezone(SH_TZ).strftime('%Y-%m-%d')
    return [{
        'id': 'cn_breadth',
        'date': today_sh,
        'pre_open': False,
        'up_count': up_count,
        'down_count': down_count,
        'flat_count': flat_count,
        'suspended_count': suspended,
        'total_active': total_active,
        'limit_up_count': limit_up,
        'limit_down_count': limit_down,
        'median_change_pct': median_pct,
        'median_method': median_method,
        'average_change_pct': avg_pct,
        'source': source_label,
        'fetched_at': now,
    }]


def _parse_tencent_board_rank(text, key):
    marker = f'v_{key}="'
    idx = text.find(marker)
    if idx < 0:
        raise ValueError(f'腾讯盘面广度缺少 {key}')
    end = text.find('"', idx + len(marker))
    parts = text[idx + len(marker):end].split('~')
    if len(parts) < 9:
        raise ValueError(f'腾讯盘面广度 {key} 字段不足')
    up = _int_non_neg(parts[2])
    flat = _int_non_neg(parts[3])
    down = _int_non_neg(parts[4])
    tot = _int_non_neg(parts[5])
    avg = _num(parts[8])
    if None in (up, flat, down, tot):
        raise ValueError(f'腾讯盘面广度 {key} 数值缺失')
    return up, flat, down, tot, avg or 0.0


def collect_backup_breadth(request, now, previous_breadth=None):
    """Backup A-share breadth via Tencent exchange rank counters + Eastmoney limit pools + Sina/Tencent median."""
    qt_text = request('https://qt.gtimg.cn/q=bkqtRank_A_sh,bkqtRank_A_sz').decode('gbk', errors='replace')
    sh_up, sh_flat, sh_down, sh_tot, sh_avg = _parse_tencent_board_rank(qt_text, 'bkqtRank_A_sh')
    sz_up, sz_flat, sz_down, sz_tot, sz_avg = _parse_tencent_board_rank(qt_text, 'bkqtRank_A_sz')
    up_count = sh_up + sz_up
    flat_count = sh_flat + sz_flat
    down_count = sh_down + sz_down
    total_active = up_count + flat_count + down_count
    if total_active < 3000:
        raise ValueError(f'腾讯沪深活跃家数过少: {total_active}')
    avg_pct = round((sh_tot * sh_avg + sz_tot * sz_avg) / max(1, sh_tot + sz_tot), 2)

    today_sh = dt.datetime.fromisoformat(str(now).replace('Z', '+00:00')).astimezone(SH_TZ).strftime('%Y-%m-%d')
    latest_date = today_sh
    try:
        k_raw = request('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh000001,day,,,2,').decode('utf-8', errors='replace')
        bars = (((json.loads(k_raw).get('data') or {}).get('sh000001') or {}).get('day')) or []
        if bars and len(str(bars[-1][0])) == 10:
            latest_date = str(bars[-1][0])
    except Exception:
        pass

    ymd = latest_date.replace('-', '')
    zt_raw = request(f'https://push2ex.eastmoney.com/getTopicZTPool?ut=7eea3edcaed734bea9cbfc24409ed989&dpt=wz.ztzt&Pageindex=0&pagesize=1&sort=fbt%3Aasc&date={ymd}').decode('utf-8', errors='replace')
    dt_raw = request(f'https://push2ex.eastmoney.com/getTopicDTPool?ut=7eea3edcaed734bea9cbfc24409ed989&dpt=wz.ztzt&Pageindex=0&pagesize=1&sort=fba%3Aasc&date={ymd}').decode('utf-8', errors='replace')
    zt_obj = json.loads(zt_raw)
    dt_obj = json.loads(dt_raw)
    limit_up = _int_non_neg((zt_obj.get('data') or {}).get('tc')) or 0
    limit_down = _int_non_neg((dt_obj.get('data') or {}).get('tc')) or 0

    median_pct = None
    median_method = 'exact_middle'
    pre_open = latest_date != today_sh
    try:
        median_pct = fetch_sina_exact_median(request, 0)
        pre_open = False
    except Exception:
        try:
            top_raw = request('https://proxy.finance.qq.com/cgi/cgi-bin/rank/hs/getBoardRankList?_appver=11.17.0&board_code=aStock&sort_type=priceRatio&direct=down&offset=10&count=5').decode('utf-8', errors='replace')
            top_rows = ((json.loads(top_raw).get('data') or {}).get('rank_list')) or []
            if any(abs(_num(x.get('zdf')) or 0.0) > 0.001 for x in top_rows):
                mid_off = total_active // 2
                mid_raw = request(f'https://proxy.finance.qq.com/cgi/cgi-bin/rank/hs/getBoardRankList?_appver=11.17.0&board_code=aStock&sort_type=priceRatio&direct=down&offset={mid_off}&count=2').decode('utf-8', errors='replace')
                mid_rows = ((json.loads(mid_raw).get('data') or {}).get('rank_list')) or []
                if mid_rows:
                    v0 = _num(mid_rows[0].get('zdf'))
                    if v0 is not None and abs(v0) <= 35:
                        median_pct = round(v0, 2)
                        pre_open = False
        except Exception:
            pass
    if median_pct is None:
        if isinstance(previous_breadth, dict) and _num(previous_breadth.get('median_change_pct')) is not None:
            median_pct = round(float(previous_breadth['median_change_pct']), 2)
            median_method = previous_breadth.get('median_method') or 'prior_session'
            pre_open = True
        else:
            median_pct = None
            median_method = 'pre_open_pending'
            pre_open = True

    return [{
        'id': 'cn_breadth',
        'date': latest_date,
        'pre_open': pre_open,
        'up_count': up_count,
        'down_count': down_count,
        'flat_count': flat_count,
        'suspended_count': 0,
        'total_active': total_active,
        'limit_up_count': limit_up,
        'limit_down_count': limit_down,
        'median_change_pct': median_pct,
        'median_method': median_method,
        'average_change_pct': avg_pct,
        'source': '腾讯财经 + 东方财富涨跌停池',
        'fetched_at': now,
    }]


def validate_breadth(rows, now, previous=None):
    if not rows or len(rows) != 1:
        raise DataInvalid('市场广度结果为空')
    r = dict(rows[0])
    for k in ('up_count', 'down_count', 'flat_count', 'limit_up_count', 'limit_down_count', 'total_active'):
        v = r.get(k)
        if not isinstance(v, int) or isinstance(v, bool) or v < 0:
            raise DataInvalid(f'市场广度字段 {k} 非有效整数')
    if r['total_active'] < 3000 or r['total_active'] > 10000:
        raise DataInvalid('全市场家数超出合理范围')
    if r['limit_up_count'] > r['up_count'] + 20 or r['limit_down_count'] > r['down_count'] + 20:
        raise DataInvalid('涨跌停家数与涨跌家数矛盾')
    med = _num(r.get('median_change_pct'))
    if med is None:
        if r.get('median_method') != 'pre_open_pending':
            raise DataInvalid('涨跌幅中位数缺失')
    elif abs(med) > 30:
        raise DataInvalid('涨跌幅中位数超出合理范围')
    return [r], []


def breadth_candidates(request, now, previous_breadth=None):
    return [
        ('财联社盘面广度与新浪中位数', lambda: collect_cls_breadth(request, now, previous_breadth)),
        ('腾讯/东财沪深盘面广度备用', lambda: collect_backup_breadth(request, now, previous_breadth)),
    ]


def _parse_em_kamt(payload, source_name, now):
    obj = json.loads(payload)
    data = obj.get('data') or {}
    sh = data.get('sh2hk') or {}
    sz = data.get('sz2hk') or {}
    # netBuyAmt unit on Eastmoney kamt is 万元 (10,000 HKD/CNY equivalent as published by exchange)
    sh_net_wan = _num(sh.get('netBuyAmt'))
    sz_net_wan = _num(sz.get('netBuyAmt'))
    if sh_net_wan is None or sz_net_wan is None:
        raise ValueError('港股通当日净买额尚未公布或字段为空')
    sh_turn_wan = _num(sh.get('buySellAmt')) or 0.0
    sz_turn_wan = _num(sz.get('buySellAmt')) or 0.0
    date_str = str(sh.get('date2') or sz.get('date2') or '').strip()
    if not date_str or len(date_str) != 10:
        date_str = dt.datetime.fromisoformat(str(now).replace('Z', '+00:00')).astimezone(SH_TZ).strftime('%Y-%m-%d')
    total_wan = sh_net_wan + sz_net_wan
    # Before 09:20 on a trading day, both buySellAmt and netBuyAmt can be 0.0 before auction; reject all-zero turnover
    if sh_turn_wan + sz_turn_wan <= 0 and abs(total_wan) == 0:
        raise ValueError('港股通当日尚未开盘成交')
    total_yuan = round(total_wan * 1e4, 2)
    return [{
        'id': 'hk_southbound',
        'date': date_str,
        'net_inflow_yuan': total_yuan,
        'net_inflow_yi': round(total_yuan / 1e8, 2),
        'sh_net_inflow_yuan': round(sh_net_wan * 1e4, 2),
        'sz_net_inflow_yuan': round(sz_net_wan * 1e4, 2),
        'turnover_yuan': round((sh_turn_wan + sz_turn_wan) * 1e4, 2),
        'unit_note': '港股通净买额',
        'realtime': True,
        'source': source_name,
        'fetched_at': now,
    }]


def _collect_em_datacenter_southbound(request, now):
    url = (
        'https://datacenter-web.eastmoney.com/api/data/v1/get?'
        'reportName=RPT_MUTUAL_DEAL_HISTORY&columns=MUTUAL_TYPE,TRADE_DATE,NET_DEAL_AMT,BUY_AMT,SELL_AMT'
        '&pageNumber=1&pageSize=8&sortColumns=TRADE_DATE&sortTypes=-1'
        '&filter=(MUTUAL_TYPE%20in%20(%22002%22,%22004%22))'
    )
    obj = json.loads(request(url).decode('utf-8', errors='replace'))
    rows = ((obj.get('result') or {}).get('data')) or []
    by_date = {}
    for row in rows:
        d = str(row.get('TRADE_DATE') or '')[:10]
        mtype = str(row.get('MUTUAL_TYPE') or '')
        net_million = _num(row.get('NET_DEAL_AMT'))
        buy_million = _num(row.get('BUY_AMT')) or 0.0
        sell_million = _num(row.get('SELL_AMT')) or 0.0
        if len(d) == 10 and mtype in ('002', '004') and net_million is not None:
            by_date.setdefault(d, {})[mtype] = (net_million, buy_million + sell_million)
    for d in sorted(by_date, reverse=True):
        pair = by_date[d]
        if '002' in pair and '004' in pair:
            sh_yuan = round(pair['002'][0] * 1e6, 2)
            sz_yuan = round(pair['004'][0] * 1e6, 2)
            total_yuan = round(sh_yuan + sz_yuan, 2)
            turn_yuan = round((pair['002'][1] + pair['004'][1]) * 1e6, 2)
            return [{
                'id': 'hk_southbound',
                'date': d,
                'net_inflow_yuan': total_yuan,
                'net_inflow_yi': round(total_yuan / 1e8, 2),
                'sh_net_inflow_yuan': sh_yuan,
                'sz_net_inflow_yuan': sz_yuan,
                'turnover_yuan': turn_yuan,
                'unit_note': '港股通盘后结算净买额',
                'realtime': False,
                'source': '东方财富数据中心（盘后结算）',
                'fetched_at': now,
            }]
    raise ValueError('未找到完整的沪深港股通历史结算记录')


def validate_southbound(rows, now, previous=None):
    if not rows or len(rows) != 1:
        raise DataInvalid('南向资金结果为空')
    r = dict(rows[0])
    for k in ('net_inflow_yuan', 'net_inflow_yi', 'sh_net_inflow_yuan', 'sz_net_inflow_yuan'):
        v = _num(r.get(k))
        if v is None or abs(v) > 5e11:
            raise DataInvalid(f'南向资金字段 {k} 异常')
    date_str = str(r.get('date') or '')
    if len(date_str) != 10:
        raise DataInvalid('南向资金日期格式异常')
    return [r], []


def southbound_candidates(request, now):
    q = 'fields1=f1,f2,f3,f4&fields2=f51,f52,f53,f54,f56,f62,f63,f65,f66'
    return [
        ('东方财富沪深港通实时资金', lambda: _parse_em_kamt(request(f'https://push2.eastmoney.com/api/qt/kamt/get?{q}').decode('utf-8', errors='replace'), '东方财富沪深港通', now)),
        ('东方财富沪深港通备用节点', lambda: _parse_em_kamt(request(f'https://82.push2.eastmoney.com/api/qt/kamt/get?{q}').decode('utf-8', errors='replace'), '东方财富沪深港通', now)),
        ('东方财富数据中心港股通结算', lambda: _collect_em_datacenter_southbound(request, now)),
    ]


def collect_margin_balance(request, now):
    url = (
        'https://datacenter-web.eastmoney.com/api/data/v1/get?'
        'reportName=RPTA_RZRQ_LSHJ&columns=DIM_DATE,RZYE,RQYE,RZRQYE,RZRQYECZ'
        '&pageNumber=1&pageSize=5&sortColumns=DIM_DATE&sortTypes=-1'
    )
    obj = json.loads(request(url).decode('utf-8', errors='replace'))
    rows = ((obj.get('result') or {}).get('data')) or []
    valid_rows = []
    for r in rows:
        d = str(r.get('DIM_DATE') or '')[:10]
        total = _num(r.get('RZRQYE'))
        rzye = _num(r.get('RZYE'))
        rqye = _num(r.get('RQYE'))
        if len(d) == 10 and total and total > 1e11 and rzye and rzye > 1e11:
            valid_rows.append({'date': d, 'total': total, 'rzye': rzye, 'rqye': rqye or 0.0})
    if len(valid_rows) < 2:
        raise ValueError('两融余额历史记录不足 2 个交易日')
    cur, prev = valid_rows[0], valid_rows[1]
    delta = cur['total'] - prev['total']
    delta_pct = (cur['total'] / prev['total'] - 1.0) * 100.0
    return [{
        'id': 'cn_margin',
        'date': cur['date'],
        'previous_date': prev['date'],
        'total_yuan': round(cur['total'], 2),
        'total_trillion': round(cur['total'] / 1e12, 4),
        'rzye_yuan': round(cur['rzye'], 2),
        'rqye_yuan': round(cur['rqye'], 2),
        'previous_total_yuan': round(prev['total'], 2),
        'delta_yuan': round(delta, 2),
        'delta_yi': round(delta / 1e8, 2),
        'delta_pct': round(delta_pct, 4),
        'rz_delta_yuan': round(cur['rzye'] - prev['rzye'], 2),
        'source': '东方财富两融数据中心',
        'fetched_at': now,
    }]


def validate_margin(rows, now, previous=None):
    if not rows or len(rows) != 1:
        raise DataInvalid('两融余额结果为空')
    r = dict(rows[0])
    total = _num(r.get('total_yuan'))
    prev = _num(r.get('previous_total_yuan'))
    delta = _num(r.get('delta_yuan'))
    if total is None or prev is None or delta is None or total < 5e11 or total > 1e13:
        raise DataInvalid('两融余额数值超出合理范围')
    if str(r.get('date') or '') <= str(r.get('previous_date') or ''):
        raise DataInvalid('两融余额交易日顺序异常')
    return [r], []


def margin_candidates(request, now):
    return [
        ('东方财富沪深两融汇总', lambda: collect_margin_balance(request, now)),
    ]


def _quote_date_from_qt(raw_clock):
    s = str(raw_clock or '').strip()
    if len(s) >= 8 and s[:8].isdigit():
        return f'{s[:4]}-{s[4:6]}-{s[6:8]}'
    if len(s) >= 10 and s[4] == '-' and s[7] == '-':
        return s[:10]
    return None


def parse_etf_kline_payload(payload, meta, source_name, now):
    obj = json.loads(payload)
    symbol = meta['id']
    item = (obj.get('data') or {}).get(symbol) or {}
    raw_bars = item.get('day') or item.get('qfqday') or []
    qt = (item.get('qt') or {}).get(symbol) or []
    if len(qt) < 35:
        raise ValueError(f'{symbol} 缺少实时盘口字段')
    price = _num(qt[3])
    prev_close = _num(qt[4])
    change = _num(qt[31])
    change_pct = _num(qt[32])
    if price is None or price <= 0:
        raise ValueError(f'{symbol} 当前价格无效')
    if change is None and prev_close:
        change = price - prev_close
    if change_pct is None and prev_close:
        change_pct = (price / prev_close - 1.0) * 100.0

    bars = []
    for b in raw_bars:
        if not isinstance(b, list) or len(b) < 3:
            continue
        d = str(b[0] or '').strip()
        c = _num(b[2])
        if len(d) == 10 and c is not None and c > 0:
            bars.append({'date': d, 'close': c})
    bars.sort(key=lambda x: x['date'])
    if len(bars) < 21:
        raise ValueError(f'{symbol} 日线数量不足 21 根 ({len(bars)})')

    quote_time = str(qt[30] or '').strip()
    quote_date = _quote_date_from_qt(quote_time) or bars[-1]['date']
    if quote_date == bars[-1]['date']:
        bars[-1] = {'date': quote_date, 'close': price}
    elif quote_date > bars[-1]['date']:
        bars.append({'date': quote_date, 'close': price})

    closes = [b['close'] for b in bars]
    ma20 = sum(closes[-20:]) / 20.0
    base_20d = closes[-21]
    return_20d_pct = (price / base_20d - 1.0) * 100.0
    ma20_bias_pct = (price / ma20 - 1.0) * 100.0

    iopv = _num(qt[78]) if len(qt) > 78 else None
    if iopv is not None and iopv <= 0:
        iopv = None
    raw_premium = _num(qt[77]) if len(qt) > 77 else None
    iopv_premium_pct = round((price / iopv - 1.0) * 100.0, 2) if iopv else (round(raw_premium, 2) if raw_premium is not None else None)
    nav = _num(qt[81]) if len(qt) > 81 else None
    if nav is not None and nav <= 0:
        nav = None

    return {
        'id': symbol,
        'code': meta['code'],
        'name': meta['name'],
        'full_name': str(qt[1] or meta['name']).strip(),
        'cross_border': bool(meta.get('cross_border')),
        'underlying': meta.get('underlying'),
        'price': round(price, 4),
        'previous_close': round(prev_close, 4) if prev_close else None,
        'change': round(change, 4) if change is not None else 0.0,
        'change_pct': round(change_pct, 2) if change_pct is not None else 0.0,
        'return_20d_pct': round(return_20d_pct, 2),
        'ma20': round(ma20, 4),
        'above_ma20': bool(price >= ma20),
        'ma20_bias_pct': round(ma20_bias_pct, 2),
        'iopv': round(iopv, 4) if iopv is not None else None,
        'iopv_premium_pct': iopv_premium_pct,
        'nav': round(nav, 4) if nav is not None else None,
        'asof': bars[-1]['date'],
        'quote_time': quote_time,
        'recent_closes': [{'date': b['date'], 'close': round(b['close'], 4)} for b in bars[-22:]],
        'source': source_name,
        'fetched_at': now,
    }


def collect_etf_momentum(request, now, alternate=False):
    host = 'https://proxy.finance.qq.com/ifzqgtimg' if alternate else 'https://web.ifzq.gtimg.cn'
    source_name = '腾讯财经备用通道' if alternate else '腾讯财经'
    items = []
    for meta in CORE_ETFS:
        url = f"{host}/appstock/app/kline/kline?param={meta['id']},day,,,65"
        payload = request(url).decode('utf-8', errors='replace')
        items.append(parse_etf_kline_payload(payload, meta, source_name, now))
    # Sort strictly by 20-day return descending
    items.sort(key=lambda r: (-r['return_20d_pct'], r['code']))
    for idx, item in enumerate(items, start=1):
        item['rank'] = idx
    return items


def validate_etf_momentum(rows, now, previous=None):
    if not rows or len(rows) != len(CORE_ETFS):
        raise DataInvalid(f'核心 ETF 数量不完整 ({len(rows) if rows else 0}/{len(CORE_ETFS)})')
    cleaned = []
    prev_ret = float('inf')
    for idx, raw in enumerate(rows, start=1):
        r = dict(raw)
        if _num(r.get('price')) is None or r['price'] <= 0:
            raise DataInvalid(f"{r.get('code')} 价格无效")
        ret20 = _num(r.get('return_20d_pct'))
        ma20 = _num(r.get('ma20'))
        if ret20 is None or abs(ret20) > 150 or ma20 is None or ma20 <= 0:
            raise DataInvalid(f"{r.get('code')} 20日动量或 MA20 异常")
        if ret20 > prev_ret + 1e-6:
            raise DataInvalid('核心 ETF 未按 20 日涨跌幅降序排列')
        prev_ret = ret20
        if r.get('cross_border') and (_num(r.get('iopv')) is None or _num(r.get('iopv_premium_pct')) is None):
            raise DataInvalid(f"跨境 ETF {r.get('code')} 缺少 IOPV 折溢价率")
        r['rank'] = idx
        cleaned.append(r)
    return cleaned, []


def etf_momentum_candidates(request, now):
    return [
        ('腾讯财经 ETF 日线与实时 IOPV', lambda: collect_etf_momentum(request, now, False)),
        ('腾讯财经备用通道（同源）', lambda: collect_etf_momentum(request, now, True)),
    ]
