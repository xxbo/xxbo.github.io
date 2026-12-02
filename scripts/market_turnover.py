"""A-share total market turnover (Shanghai + Shenzhen) and same-minute comparison vs previous trading day."""
import datetime as dt
import json
import math
from zoneinfo import ZoneInfo
from data_health import DataInvalid

SH_TZ = ZoneInfo('Asia/Shanghai')
CODES = ('sh000001', 'sz399001')


def _regular_clock(raw):
    if not isinstance(raw, str) or len(raw) != 4 or not raw.isdigit():
        return None
    hh, mm = int(raw[:2]), int(raw[2:])
    mins = hh * 60 + mm
    if (570 <= mins <= 690) or (780 <= mins <= 900):
        return f'{hh:02d}:{mm:02d}'
    return None


def _parse_code_days(payload, code):
    obj = json.loads(payload)
    raw_days = ((obj.get('data') or {}).get(code) or {}).get('data')
    if not isinstance(raw_days, list):
        raise ValueError(f'{code} 缺少多日分时数据')
    days = {}
    for entry in raw_days:
        raw_date = str(entry.get('date') or '')
        if len(raw_date) != 8 or not raw_date.isdigit():
            continue
        day = f'{raw_date[:4]}-{raw_date[4:6]}-{raw_date[6:8]}'
        pts = {}
        for item in entry.get('data') or []:
            parts = str(item).split()
            if len(parts) < 4:
                continue
            clock = _regular_clock(parts[0])
            if not clock:
                continue
            try:
                amt = float(parts[3])
            except (TypeError, ValueError):
                continue
            if math.isfinite(amt) and amt > 0:
                pts[clock] = amt
        if pts:
            days[day] = [{'time': k, 'amount': pts[k]} for k in sorted(pts)]
    return days


def _at_or_before(points, clock):
    picked = None
    for pt in points:
        if pt['time'] <= clock:
            picked = pt['amount']
        else:
            break
    return picked if picked is not None else points[0]['amount']


def parse_turnover(sh_payload, sz_payload, source_name, now):
    sh_days = _parse_code_days(sh_payload, 'sh000001')
    sz_days = _parse_code_days(sz_payload, 'sz399001')
    common_dates = sorted((d for d in sh_days if d in sz_days), reverse=True)
    # Pick the newest day that has valid turnover and a complete previous trading day
    for idx in range(len(common_dates) - 1):
        today_date = common_dates[idx]
        prev_date = common_dates[idx + 1]
        sh_today, sz_today = sh_days[today_date], sz_days[today_date]
        sh_prev, sz_prev = sh_days[prev_date], sz_days[prev_date]
        if sh_prev[-1]['time'] < '14:55' or sz_prev[-1]['time'] < '14:55':
            continue
        common_clock = min(sh_today[-1]['time'], sz_today[-1]['time'])
        sh_now = _at_or_before(sh_today, common_clock)
        sz_now = _at_or_before(sz_today, common_clock)
        sh_prev_same = _at_or_before(sh_prev, common_clock)
        sz_prev_same = _at_or_before(sz_prev, common_clock)
        sh_prev_full = sh_prev[-1]['amount']
        sz_prev_full = sz_prev[-1]['amount']
        total = sh_now + sz_now
        prev_same = sh_prev_same + sz_prev_same
        prev_total = sh_prev_full + sz_prev_full
        if prev_same <= 0 or prev_total <= 0:
            continue
        return [{
            'id': 'cn_turnover',
            'date': today_date,
            'previous_date': prev_date,
            'time': common_clock,
            'closed': common_clock >= '15:00',
            'total': round(total, 2),
            'sh_total': round(sh_now, 2),
            'sz_total': round(sz_now, 2),
            'previous_same_time': round(prev_same, 2),
            'previous_total': round(prev_total, 2),
            'delta': round(total - prev_same, 2),
            'delta_pct': round((total / prev_same - 1) * 100, 4),
            'quote_at': f'{today_date}T{common_clock}:00+08:00',
            'source': source_name,
            'fetched_at': now,
        }]
    raise ValueError('未找到可对齐的今日与昨日两市分时成交额')


def tencent_turnover(request, now, alternate=False):
    host = 'https://proxy.finance.qq.com/ifzqgtimg' if alternate else 'https://web.ifzq.gtimg.cn'
    name = '腾讯财经备用通道' if alternate else '腾讯财经'
    sh = request(f'{host}/appstock/app/day/query?code=sh000001')
    sz = request(f'{host}/appstock/app/day/query?code=sz399001')
    return parse_turnover(sh, sz, name, now)


def validate_turnover(rows, now, previous=None):
    if not rows or len(rows) != 1:
        raise DataInvalid('成交额结果为空')
    row = dict(rows[0])
    for key in ('total', 'sh_total', 'sz_total', 'previous_same_time', 'previous_total', 'delta', 'delta_pct'):
        val = row.get(key)
        if not isinstance(val, (int, float)) or isinstance(val, bool) or not math.isfinite(val):
            raise DataInvalid(f'成交额字段 {key} 非有限数值')
    if row['total'] < 1e9 or row['previous_same_time'] < 1e9 or row['previous_total'] < 1e10:
        raise DataInvalid('两市成交额超出合理下限')
    if row['date'] <= row['previous_date']:
        raise DataInvalid('成交额交易日顺序异常')
    current = dt.datetime.fromisoformat(str(now).replace('Z', '+00:00')).astimezone(SH_TZ)
    quote_at = dt.datetime.fromisoformat(row['quote_at']).astimezone(SH_TZ)
    if quote_at > current + dt.timedelta(minutes=3):
        raise DataInvalid('成交额时间晚于当前采集时刻')
    if (current - quote_at).days > 12:
        raise DataInvalid('成交额日期过旧')
    if previous and previous.get('quote_at'):
        prev_at = dt.datetime.fromisoformat(previous['quote_at']).astimezone(SH_TZ)
        if quote_at < prev_at:
            raise DataInvalid('拒绝成交额时刻回退')
    return [row], []


def turnover_candidates(request, now):
    return [
        ('腾讯财经两市分时量能', lambda: tencent_turnover(request, now, False)),
        ('腾讯财经备用通道（同源）', lambda: tencent_turnover(request, now, True)),
    ]
