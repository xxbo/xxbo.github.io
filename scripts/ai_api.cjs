'use strict';
/* Standardized, zero-auth, token-efficient AI interface for static GitHub Pages & dynamic Express. */
const Technical = require('../technical.js');
const MarketContext = require('../market-context.js');
const Calendar = require('../calendar.js');
const GlobalMarkets = require('../global.js');
const HomeFeed = require('../feed.js');

const DEFAULT_SITE_URL = 'https://xxbo.github.io';
const API_VERSION = '1.0.0';

const round = (v, digits = 2) =>
  typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(digits)) : null;

function formatBeijingTime(iso) {
  const ms = Date.parse(iso || '');
  if (!Number.isFinite(ms)) return null;
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(ms));
  return parts.replace(' ', 'T') + '+08:00';
}

function formatYuanText(yuan, signed = false) {
  if (typeof yuan !== 'number' || !Number.isFinite(yuan)) return null;
  const sign = signed ? (yuan > 0 ? '+' : yuan < 0 ? '-' : '') : yuan < 0 ? '-' : '';
  const abs = Math.abs(yuan);
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)} 万亿元`;
  if (abs >= 1e8) return `${sign}${Math.round(abs / 1e8).toLocaleString('zh-CN')} 亿元`;
  return `${sign}${Math.round(abs).toLocaleString('zh-CN')} 元`;
}

function summarizeSourceHealth(sources) {
  const core = (sources || []).filter(
    (s) => s && !s.aggregate && s.id !== 'markets' && !String(s.id || '').startsWith('leisure:'),
  );
  const okPrimary = core.filter((s) => s.status === 'ok' && s.mode !== 'backup').length;
  const okBackup = core.filter((s) => s.status === 'ok' && s.mode === 'backup').length;
  const cachedFallback = core.filter((s) => s.status !== 'ok' && (s.count || 0) > 0).length;
  const unavailable = core.filter((s) => s.status !== 'ok' && !(s.count > 0)).length;
  return {
    core_sources_total: core.length,
    ok_primary: okPrimary,
    ok_backup: okBackup,
    cached_fallback: cachedFallback,
    unavailable,
    status: unavailable === 0 && cachedFallback === 0 ? 'healthy' : 'degraded',
  };
}

function buildMeta(data, siteUrl = DEFAULT_SITE_URL) {
  const base = String(siteUrl || DEFAULT_SITE_URL).replace(/\/+$/, '');
  const generatedAt = data?.generated_at || null;
  return {
    site_name: '观潮 · XXBO 个人财经与新闻台',
    site_url: base,
    api_version: API_VERSION,
    language: 'zh-CN',
    generated_at: generatedAt,
    beijing_time: formatBeijingTime(generatedAt),
    timezone: 'Asia/Shanghai',
    data_notes:
      '所有行情、成交额、快讯与宏观日历均按实际采集快照标注原始时间；日线技术指标仅基于已完成日线客观描述，不含涨跌预测或投资建议。',
    source_health: summarizeSourceHealth(data?.sources),
  };
}

function formatTurnover(turnover) {
  if (!turnover || typeof turnover !== 'object' || !Number.isFinite(turnover.total)) {
    return {
      available: false,
      note: '当前快照暂未获取到沪深两市成交额数据。',
    };
  }
  const closed = Boolean(turnover.closed);
  const basis = closed ? '较昨日全天' : '较昨日同刻';
  const deltaYuan = Number.isFinite(turnover.delta) ? round(turnover.delta, 2) : null;
  const deltaPct = Number.isFinite(turnover.delta_pct) ? round(turnover.delta_pct, 2) : null;
  const direction =
    deltaYuan === null ? '持平' : deltaYuan > 0 ? '放量' : deltaYuan < 0 ? '缩量' : '持平';
  const totalText = formatYuanText(turnover.total);
  const shText = formatYuanText(turnover.sh_total);
  const szText = formatYuanText(turnover.sz_total);
  const prevSameText = formatYuanText(turnover.previous_same_time);
  const prevTotalText = formatYuanText(turnover.previous_total);
  const deltaText = formatYuanText(deltaYuan, true);
  const pctOfYesterdayFull =
    Number.isFinite(turnover.previous_total) && turnover.previous_total > 0
      ? round((turnover.total / turnover.previous_total) * 100, 2)
      : null;
  const deltaPhrase =
    deltaText && deltaPct !== null
      ? `${basis}${direction} ${deltaText.replace(/^[+-]/, '')}（${deltaPct > 0 ? '+' : ''}${deltaPct.toFixed(2)}%）`
      : '';
  return {
    available: true,
    market: '沪深两市（上证综合指数 + 深证成份指数成交额合计）',
    date: turnover.date || null,
    time: turnover.time || null,
    quote_at: turnover.quote_at || null,
    session_status: closed ? '已收盘（全天成交额）' : '盘中累计成交额',
    closed,
    total_yuan: round(turnover.total, 2),
    total_yi_yuan: round(turnover.total / 1e8, 2),
    total_text: totalText,
    sh_total_yuan: round(turnover.sh_total, 2),
    sh_total_yi_yuan: round(turnover.sh_total / 1e8, 2),
    sh_total_text: shText,
    sz_total_yuan: round(turnover.sz_total, 2),
    sz_total_yi_yuan: round(turnover.sz_total / 1e8, 2),
    sz_total_text: szText,
    previous_date: turnover.previous_date || null,
    comparison_basis: basis,
    direction,
    previous_same_time_yuan: round(turnover.previous_same_time, 2),
    previous_same_time_text: prevSameText,
    previous_total_yuan: round(turnover.previous_total, 2),
    previous_total_text: prevTotalText,
    delta_yuan: deltaYuan,
    delta_yi_yuan: deltaYuan !== null ? round(deltaYuan / 1e8, 2) : null,
    delta_text: deltaText,
    delta_pct: deltaPct,
    pct_of_previous_full_day: pctOfYesterdayFull,
    source: turnover.source || null,
    fetched_at: turnover.fetched_at || null,
    summary_text: `沪深两市${closed ? '全天' : `截至 ${turnover.time || ''} `}成交额 ${totalText}（沪 ${shText} / 深 ${szText}）${deltaPhrase ? '，' + deltaPhrase : ''}${!closed && prevTotalText ? `，昨日全天 ${prevTotalText}` : ''}。`,
  };
}

function formatMarketItem(m, { detailed = false } = {}) {
  const assetClass = GlobalMarkets.asset(m);
  const precision = m.precision ?? (assetClass === 'fx' && m.unit !== '点' ? 4 : 2);
  const base = {
    id: m.id,
    name: m.name,
    symbol: m.symbol || m.id,
    region: m.region || null,
    asset_class: assetClass,
    price: round(m.price, precision + 2),
    price_text: GlobalMarkets.value(m),
    change: round(m.change, precision + 2),
    change_pct: round(m.change_pct, 2),
    delta_text: GlobalMarkets.delta(m),
    unit: m.unit || (assetClass === 'rates' ? '%' : null),
    currency: m.currency || null,
    quote_time: m.quote_time || m.quote_date || null,
    quote_at: m.quote_at || null,
    quote_timezone: m.quote_timezone || null,
    source: m.source || null,
    status: m.status || 'ok',
  };

  if (assetClass === 'rates') {
    const obs = Array.isArray(m.observations) ? m.observations.slice(-5) : [];
    base.change_bp = Number.isFinite(m.change) ? round(m.change * 100, 1) : null;
    if (m.comparison_basis) base.comparison_basis = m.comparison_basis;
    if (detailed && obs.length) base.recent_observations = obs;
    return base;
  }

  const tech = Technical.analyze(m.history);
  if (tech.available) {
    const ctx = MarketContext.analyze(tech);
    const cur = tech.current;
    const ma20Bias =
      Number.isFinite(cur.ma20) && cur.ma20 !== 0 ? ((cur.close / cur.ma20 - 1) * 100) : null;
    const ma60Bias =
      Number.isFinite(cur.ma60) && cur.ma60 !== 0 ? ((cur.close / cur.ma60 - 1) * 100) : null;
    base.technical = {
      asof: tech.asof,
      stage: ctx.available ? ctx.stage : '样本不足',
      ma5: round(cur.ma5, precision),
      ma20: round(cur.ma20, precision),
      ma60: round(cur.ma60, precision),
      ma20_bias_pct: round(ma20Bias, 2),
      ma60_bias_pct: round(ma60Bias, 2),
      rsi14: round(cur.rsi, 1),
      macd_dif: round(cur.dif, precision + 2),
      macd_dea: round(cur.dea, precision + 2),
      macd_hist: round(cur.hist, precision + 2),
      macd_cross: tech.cross || null,
      return_5d_pct: round(tech.returns?.[5], 2),
      return_20d_pct: round(tech.returns?.[20], 2),
      return_60d_pct: round(tech.returns?.[60], 2),
      volatility_20d_pct: round(tech.volatility, 2),
      volume_ratio_20d: round(tech.volumeRatio, 2),
      high_20d: round(tech.high20, precision),
      low_20d: round(tech.low20, precision),
    };
    if (detailed) {
      if (ctx.available && Array.isArray(ctx.signals) && ctx.signals.length) {
        base.technical.recent_signals = ctx.signals.slice(0, 4);
      }
      base.recent_bars = tech.bars.slice(-5).map((b) => ({
        date: b.date,
        open: round(b.open, precision),
        high: round(b.high, precision),
        low: round(b.low, precision),
        close: round(b.close, precision),
        volume: Number.isFinite(b.volume) ? b.volume : null,
      }));
    }
  }

  if (detailed && m.intraday && Array.isArray(m.intraday.points) && m.intraday.points.length) {
    const prices = m.intraday.points.map((p) => p.price).filter(Number.isFinite);
    if (prices.length) {
      const firstPt = m.intraday.points[0];
      const lastPt = m.intraday.points.at(-1);
      base.intraday_summary = {
        date: m.intraday.date || null,
        timezone: m.intraday.timezone || null,
        points_count: m.intraday.points.length,
        previous_close: round(m.intraday.previous_close, precision),
        open_time: firstPt.time,
        open_price: round(firstPt.price, precision),
        latest_time: lastPt.time,
        latest_price: round(lastPt.price, precision),
        session_high: round(Math.max(...prices), precision),
        session_low: round(Math.min(...prices), precision),
        source: m.intraday.source || null,
      };
    }
  }

  return base;
}

function cleanText(text, maxLen = 280) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  return normalized.length > maxLen ? normalized.slice(0, maxLen - 1) + '…' : normalized;
}

function formatNewsItem(n, { maxSummary = 260 } = {}) {
  return {
    id: n.id,
    title: String(n.title || '').trim(),
    summary: cleanText(n.summary, maxSummary),
    category: n.category || '金融',
    kind: n.kind || 'headline',
    source: n.source || null,
    published_at: n.published_at || null,
    beijing_time: formatBeijingTime(n.published_at),
    event_id: n.event_id || null,
    url: n.url || null,
  };
}

function selectChineseNews(data, { includeLeisure = false } = {}) {
  const seenIds = new Set();
  const seenTitles = new Set();
  const rows = [...(data?.news || [])]
    .filter((n) => n && n.title && (includeLeisure || !n.leisure) && HomeFeed.chinese(n))
    .sort((a, b) => (Date.parse(b.published_at || '') || 0) - (Date.parse(a.published_at || '') || 0));
  const out = [];
  for (const n of rows) {
    const normTitle = HomeFeed.title(n.title);
    if (seenIds.has(n.id) || (normTitle && seenTitles.has(normTitle))) continue;
    seenIds.add(n.id);
    if (normTitle) seenTitles.add(normTitle);
    out.push(n);
  }
  return out;
}

function formatEvents(data, { limit = 30, timelineLimit = 5 } = {}) {
  const newsMap = new Map((data?.news || []).filter((n) => n && n.id).map((n) => [n.id, n]));
  const events = (data?.events || [])
    .filter((e) => e && e.active !== false && e.title && HomeFeed.chinese({ title: e.title }))
    .map((e) => {
      const articles = (e.articles || [])
        .map((a) => newsMap.get(a.id) || a)
        .filter((a) => a && a.title && !a.leisure && HomeFeed.chinese(a))
        .sort((a, b) => (Date.parse(b.published_at || '') || 0) - (Date.parse(a.published_at || '') || 0));
      const sources = [...new Set(articles.map((a) => a.source).filter(Boolean))];
      const latest = articles[0] || null;
      return {
        id: e.id,
        title: e.title,
        category: e.category || latest?.category || '金融',
        source_count: sources.length || (Array.isArray(e.sources) ? e.sources.length : 1),
        sources: sources.length ? sources : e.sources || [],
        article_count: articles.length,
        first_seen: e.first_seen || null,
        last_activity: latest?.published_at || e.last_activity || null,
        last_activity_beijing: formatBeijingTime(latest?.published_at || e.last_activity),
        latest_summary: latest ? cleanText(latest.summary, 240) : '',
        timeline: articles.slice(0, timelineLimit).map((a) => ({
          id: a.id,
          title: a.title,
          source: a.source || null,
          published_at: a.published_at || null,
          url: a.url || null,
        })),
      };
    })
    .filter((e) => e.article_count > 0);

  events.sort((a, b) => {
    const resA = a.source_count >= 2 ? 1 : 0;
    const resB = b.source_count >= 2 ? 1 : 0;
    if (resB !== resA) return resB - resA;
    if (resB && b.source_count !== a.source_count) {
      const ageDiffHours =
        Math.abs((Date.parse(b.last_activity || '') || 0) - (Date.parse(a.last_activity || '') || 0)) /
        3600000;
      if (ageDiffHours <= 18) return b.source_count - a.source_count;
    }
    return (Date.parse(b.last_activity || '') || 0) - (Date.parse(a.last_activity || '') || 0);
  });

  return events.slice(0, limit);
}

function formatCalendarRow(c, nowMs) {
  const surp = Calendar.surprise(c);
  return {
    id: c.id,
    title: c.title,
    country: c.country || null,
    date: c.date || null,
    time: c.time || null,
    scheduled_at: c.scheduled_at || null,
    schedule_label: Calendar.scheduleLabel(c),
    status: Calendar.status(c, nowMs),
    released: Calendar.released(c),
    actual: Calendar.hasValue(c.actual) ? Calendar.formatValue(c, 'actual') : null,
    forecast: Calendar.hasValue(c.forecast) ? Calendar.formatValue(c, 'forecast') : null,
    previous: Calendar.hasValue(c.previous) ? Calendar.formatValue(c, 'previous') : null,
    unit: c.unit || null,
    surprise: surp ? surp.text : null,
    source: c.result_source || c.source || null,
    url: c.result_url || c.url || null,
  };
}

function buildCalendarDataset(data, { nowMs, releasedLimit = 25, upcomingLimit = 30 } = {}) {
  const refNow = Number.isFinite(nowMs) ? nowMs : Date.parse(data?.generated_at || '') || Date.now();
  const rows = (data?.calendar || []).filter((c) => c && c.title && HomeFeed.chinese({ title: c.title }));
  const released = Calendar.select(rows, { mode: 'released' }, refNow)
    .filter((c) => {
      const t = Date.parse(c.scheduled_at || c.date || '');
      return !Number.isFinite(t) || t >= refNow - 14 * 86400000;
    })
    .slice(0, releasedLimit)
    .map((c) => formatCalendarRow(c, refNow));
  const upcoming = Calendar.select(rows, { mode: 'upcoming' }, refNow)
    .filter((c) => {
      const t = Date.parse(c.scheduled_at || c.date || '');
      return !Number.isFinite(t) || t <= refNow + 21 * 86400000;
    })
    .slice(0, upcomingLimit)
    .map((c) => formatCalendarRow(c, refNow));
  return { released, upcoming };
}

function buildIndexPayload(data, siteUrl = DEFAULT_SITE_URL) {
  const base = String(siteUrl || DEFAULT_SITE_URL).replace(/\/+$/, '');
  return {
    meta: buildMeta(data, base),
    usage_for_ai: {
      recommended_single_call_json: `${base}/api/v1/brief.json`,
      recommended_single_call_markdown: `${base}/llms.txt`,
      openapi_spec: `${base}/openapi.json`,
      authentication: 'none（公开只读接口，免 API Key，支持 CORS 跨域直连）',
    },
    endpoints: [
      {
        id: 'llms_txt',
        path: '/llms.txt',
        url: `${base}/llms.txt`,
        format: 'text/plain; charset=utf-8',
        description: '面向大模型单次读取的精炼中文 Markdown 全景简报（含两市成交额、25 项全球行情、共振事件、要闻快讯与宏观日历）。',
      },
      {
        id: 'llms_full_txt',
        path: '/llms-full.txt',
        url: `${base}/llms-full.txt`,
        format: 'text/plain; charset=utf-8',
        description: '扩展版中文 Markdown 深度数据报告（含完整技术面指标、更多新闻摘要、事件时间线与完整日历）。',
      },
      {
        id: 'brief',
        path: '/api/v1/brief.json',
        url: `${base}/api/v1/brief.json`,
        format: 'application/json; charset=utf-8',
        description: 'AI 首选全量精简快照（单次请求获取两市资金量、25 项全球市场与技术面、多源共振事件、最新要闻、7×24 快讯及宏观日历）。',
      },
      {
        id: 'turnover',
        path: '/api/v1/turnover.json',
        url: `${base}/api/v1/turnover.json`,
        format: 'application/json; charset=utf-8',
        description: '大盘资金量与量能接口（沪深两市实时/收盘成交额、沪深拆分、较昨日同刻/全天放缩量对比，以及核心标的 20 日量比）。',
      },
      {
        id: 'markets',
        path: '/api/v1/markets.json',
        url: `${base}/api/v1/markets.json`,
        format: 'application/json; charset=utf-8',
        description: '25 项全球股指、VIX、在岸/离岸汇率、大宗商品、数字资产与美债收益率报价、分时高低点、已完成日线技术指标及近 5 日 K 线。',
        server_query_params: ['region', 'asset_class', 'ids'],
      },
      {
        id: 'news',
        path: '/api/v1/news.json',
        url: `${base}/api/v1/news.json`,
        format: 'application/json; charset=utf-8',
        description: '纯中文权威财经、科技、全球与政策要闻及 7×24 即时电报列表（自动去重并排除休闲副刊）。',
        server_query_params: ['category', 'kind', 'source', 'q', 'limit'],
      },
      {
        id: 'events',
        path: '/api/v1/events.json',
        url: `${base}/api/v1/events.json`,
        format: 'application/json; charset=utf-8',
        description: '多来源聚合事件追踪档案（按多源共振度与最新进展排序，附报道时间线）。',
        server_query_params: ['category', 'min_sources', 'q', 'limit'],
      },
      {
        id: 'calendar',
        path: '/api/v1/calendar.json',
        url: `${base}/api/v1/calendar.json`,
        format: 'application/json; charset=utf-8',
        description: '中、美及全球重要宏观经济日历（含最新公布实际值、预期差与未来日程）。',
        server_query_params: ['country', 'mode', 'q', 'limit'],
      },
      {
        id: 'openapi',
        path: '/openapi.json',
        url: `${base}/openapi.json`,
        format: 'application/json; charset=utf-8',
        description: 'OpenAPI 3.1.0 标准规范文件，可直接导入 ChatGPT Actions、Dify、Coze（扣子）、FastGPT 或 MCP 工具桥。',
      },
    ],
  };
}

function buildTurnoverPayload(data, siteUrl = DEFAULT_SITE_URL) {
  const markets = (data?.markets || []).map((m) => formatMarketItem(m, { detailed: false }));
  const volumeActivity = markets
    .filter((m) => m.technical && Number.isFinite(m.technical.volume_ratio_20d))
    .map((m) => ({
      id: m.id,
      name: m.name,
      region: m.region,
      price_text: m.price_text,
      delta_text: m.delta_text,
      asof: m.technical.asof,
      volume_ratio_20d: m.technical.volume_ratio_20d,
      activity_state:
        m.technical.volume_ratio_20d >= 1.3
          ? '较20日均量放大'
          : m.technical.volume_ratio_20d <= 0.7
            ? '较20日均量收缩'
            : '接近20日均量',
    }));
  return {
    meta: buildMeta(data, siteUrl),
    capital_turnover: formatTurnover(data?.turnover),
    market_volume_activity: volumeActivity,
  };
}

function buildMarketsPayload(data, siteUrl = DEFAULT_SITE_URL) {
  const rawMarkets = data?.markets || [];
  const spread = GlobalMarkets.spread(rawMarkets);
  const items = rawMarkets.map((m) => formatMarketItem(m, { detailed: true }));
  return {
    meta: buildMeta(data, siteUrl),
    count: items.length,
    capital_turnover_brief: formatTurnover(data?.turnover),
    us_treasury_spread_10y_2y: spread
      ? {
          date: spread.date,
          spread_bp: round(spread.bp, 1),
          inverted: spread.bp < 0,
          text: `${spread.bp > 0 ? '+' : ''}${spread.bp.toFixed(1)} bp（${spread.bp < 0 ? '倒挂' : '正利差'}）`,
        }
      : null,
    groups: GlobalMarkets.groups,
    markets: items,
  };
}

function buildNewsPayload(data, siteUrl = DEFAULT_SITE_URL) {
  const all = selectChineseNews(data, { includeLeisure: false });
  const items = all.slice(0, 120).map((n) => formatNewsItem(n, { maxSummary: 300 }));
  const counts = {};
  for (const item of items) counts[item.category] = (counts[item.category] || 0) + 1;
  return {
    meta: buildMeta(data, siteUrl),
    count: items.length,
    category_counts: counts,
    items,
  };
}

function buildEventsPayload(data, siteUrl = DEFAULT_SITE_URL) {
  const events = formatEvents(data, { limit: 45, timelineLimit: 6 });
  return {
    meta: buildMeta(data, siteUrl),
    count: events.length,
    events,
  };
}

function buildCalendarPayload(data, siteUrl = DEFAULT_SITE_URL) {
  const cal = buildCalendarDataset(data, { releasedLimit: 35, upcomingLimit: 45 });
  return {
    meta: buildMeta(data, siteUrl),
    released_count: cal.released.length,
    upcoming_count: cal.upcoming.length,
    released: cal.released,
    upcoming: cal.upcoming,
  };
}

function buildBriefPayload(data, siteUrl = DEFAULT_SITE_URL) {
  const rawMarkets = data?.markets || [];
  const spread = GlobalMarkets.spread(rawMarkets);
  const allNews = selectChineseNews(data, { includeLeisure: false });
  const headlines = allNews
    .filter((n) => n.kind === 'headline' || n.featured)
    .slice(0, 28)
    .map((n) => formatNewsItem(n, { maxSummary: 180 }));
  const flashes = allNews
    .filter((n) => n.kind === 'flash')
    .slice(0, 24)
    .map((n) => formatNewsItem(n, { maxSummary: 180 }));
  const cal = buildCalendarDataset(data, { releasedLimit: 12, upcomingLimit: 15 });
  return {
    meta: buildMeta(data, siteUrl),
    capital_turnover: formatTurnover(data?.turnover),
    us_treasury_spread_10y_2y_bp: spread ? round(spread.bp, 1) : null,
    markets: rawMarkets.map((m) => formatMarketItem(m, { detailed: false })),
    top_events: formatEvents(data, { limit: 12, timelineLimit: 3 }),
    headlines,
    flashes,
    calendar: cal,
  };
}

function buildMarkdownBrief(data, { full = false, siteUrl = DEFAULT_SITE_URL } = {}) {
  const base = String(siteUrl || DEFAULT_SITE_URL).replace(/\/+$/, '');
  const meta = buildMeta(data, base);
  const turnover = formatTurnover(data?.turnover);
  const rawMarkets = data?.markets || [];
  const spread = GlobalMarkets.spread(rawMarkets);
  const markets = rawMarkets.map((m) => formatMarketItem(m, { detailed: full }));
  const events = formatEvents(data, { limit: full ? 25 : 10, timelineLimit: full ? 5 : 2 });
  const allNews = selectChineseNews(data, { includeLeisure: false });
  const headlines = allNews
    .filter((n) => n.kind === 'headline' || n.featured)
    .slice(0, full ? 50 : 20)
    .map((n) => formatNewsItem(n, { maxSummary: full ? 280 : 140 }));
  const flashes = allNews
    .filter((n) => n.kind === 'flash')
    .slice(0, full ? 35 : 15)
    .map((n) => formatNewsItem(n, { maxSummary: full ? 240 : 140 }));
  const cal = buildCalendarDataset(data, {
    releasedLimit: full ? 25 : 10,
    upcomingLimit: full ? 25 : 12,
  });

  const lines = [];
  lines.push(`# 观潮 · XXBO 个人财经与新闻台${full ? '（完整 AI 数据报告）' : ''}`);
  lines.push('');
  lines.push(
    `> 纯中文全球市场行情、沪深两市资金量（大盘成交额）、多源共振要闻、7×24 财经电报与宏观经济日历工作台。快照生成时间：${meta.beijing_time || meta.generated_at || '未知'}（北京时间），核心数据源状态：${meta.source_health.status === 'healthy' ? '正常' : '部分备用/缓存'}（主源 ${meta.source_health.ok_primary} / 备用 ${meta.source_health.ok_backup}${meta.source_health.cached_fallback ? ` / 缓存 ${meta.source_health.cached_fallback}` : ''}）。`,
  );
  lines.push('');
  lines.push('## 机器可读接口（免鉴权 · 支持 CORS）');
  lines.push(`- 综合快照 JSON（推荐 AI 首选）：${base}/api/v1/brief.json`);
  lines.push(`- 大盘资金量与量比 JSON：${base}/api/v1/turnover.json`);
  lines.push(`- 全球 25 项行情与技术指标 JSON：${base}/api/v1/markets.json`);
  lines.push(`- 权威财经/科技/全球中文资讯 JSON：${base}/api/v1/news.json`);
  lines.push(`- 多源聚合事件追踪 JSON：${base}/api/v1/events.json`);
  lines.push(`- 宏观经济日历 JSON：${base}/api/v1/calendar.json`);
  lines.push(`- OpenAPI 3.1 规范（供 GPT Actions / Dify / Coze / MCP 导入）：${base}/openapi.json`);
  lines.push(`- 扩展版 Markdown 报告：${base}/llms-full.txt`);
  lines.push('');

  lines.push('## 一、沪深两市资金量（大盘成交额）');
  if (turnover.available) {
    lines.push(`- **最新概况**：${turnover.summary_text}`);
    lines.push(
      `- **分市场明细**：上证成交额 ${turnover.sh_total_text}，深证成交额 ${turnover.sz_total_text}（交易日 ${turnover.date} ${turnover.time || ''}，${turnover.session_status}）。`,
    );
    lines.push(
      `- **昨日对比**：基准交易日 ${turnover.previous_date || '—'}，${turnover.comparison_basis}（${turnover.previous_same_time_text || '—'}）变化 ${turnover.delta_text || '—'}（${turnover.delta_pct !== null ? (turnover.delta_pct > 0 ? '+' : '') + turnover.delta_pct.toFixed(2) + '%' : '—'}），昨日全天成交额 ${turnover.previous_total_text || '—'}。`,
    );
  } else {
    lines.push(`- ${turnover.note}`);
  }
  lines.push('');

  lines.push('## 二、全球市场行情与技术结构');
  if (spread) {
    lines.push(
      `- **美债 10Y-2Y 期限利差**：${spread.bp > 0 ? '+' : ''}${spread.bp.toFixed(1)} bp（观测日 ${spread.date}，${spread.bp < 0 ? '曲线倒挂' : '正利差'}）`,
    );
    lines.push('');
  }
  if (full) {
    lines.push(
      '| 标的 | 区域 | 最新报价 | 涨跌 | 报价时间 | 日线结构 | MA20偏离 | RSI(14) | 5日/20日涨跌 | 20日量比 |',
    );
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const m of markets) {
      const t = m.technical;
      const bias = t && t.ma20_bias_pct !== null ? `${t.ma20_bias_pct > 0 ? '+' : ''}${t.ma20_bias_pct}%` : '—';
      const rsi = t && t.rsi14 !== null ? String(t.rsi14) : '—';
      const r5 = t && t.return_5d_pct !== null ? `${t.return_5d_pct > 0 ? '+' : ''}${t.return_5d_pct}%` : '—';
      const r20 = t && t.return_20d_pct !== null ? `${t.return_20d_pct > 0 ? '+' : ''}${t.return_20d_pct}%` : '—';
      const vr = t && t.volume_ratio_20d !== null ? `${t.volume_ratio_20d}x` : '—';
      lines.push(
        `| ${m.name} (\`${m.id}\`) | ${m.region || '—'} | ${m.price_text} | ${m.delta_text} | ${m.quote_time || '—'} | ${t ? t.stage : '日度收益率'} | ${bias} | ${rsi} | ${r5} / ${r20} | ${vr} |`,
      );
    }
  } else {
    lines.push('| 标的 | 区域 | 最新报价 | 涨跌 | 报价时间 | 技术结构 / 备注 |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const m of markets) {
      const t = m.technical;
      const note = t
        ? `${t.stage}${t.ma20_bias_pct !== null ? ` · MA20 ${t.ma20_bias_pct > 0 ? '+' : ''}${t.ma20_bias_pct}%` : ''}${t.rsi14 !== null ? ` · RSI ${t.rsi14}` : ''}`
        : m.comparison_basis || '官方日度收益率';
      lines.push(
        `| ${m.name} (\`${m.id}\`) | ${m.region || '—'} | ${m.price_text} | ${m.delta_text} | ${m.quote_time || '—'} | ${note} |`,
      );
    }
  }
  lines.push('');

  lines.push('## 三、多源共振要闻与焦点事件');
  if (events.length) {
    for (const ev of events) {
      const resonanceTag = ev.source_count >= 2 ? `[${ev.source_count}源报道: ${ev.sources.slice(0, 4).join('/')}] ` : '';
      lines.push(
        `- **${ev.title}** ${resonanceTag}（${ev.category} · ${ev.last_activity_beijing || ev.last_activity || ''}）${ev.latest_summary ? '：' + ev.latest_summary : ''}`,
      );
      if (full && ev.timeline.length > 1) {
        for (const item of ev.timeline) {
          lines.push(`  - [${item.source || '来源'}] ${item.title} (${formatBeijingTime(item.published_at) || item.published_at || ''})`);
        }
      }
    }
  } else {
    lines.push('- 当前暂无活跃聚合事件。');
  }
  lines.push('');

  lines.push('## 四、最新权威要闻（纯中文源）');
  for (const n of headlines) {
    const summaryPart = n.summary && n.summary !== n.title ? ` — ${n.summary}` : '';
    lines.push(
      `- [${n.category} · ${n.source || '媒体'} · ${n.beijing_time || n.published_at || ''}] **${n.title}**${summaryPart}${n.url ? ` (${n.url})` : ''}`,
    );
  }
  lines.push('');

  lines.push('## 五、7×24 即时财经电报');
  if (flashes.length) {
    for (const f of flashes) {
      const body = f.summary && f.summary !== f.title ? `：${f.summary}` : '';
      lines.push(`- [${f.beijing_time || f.published_at || ''} · ${f.source || '快讯'}] **${f.title}**${body}`);
    }
  } else {
    lines.push('- 当前窗口内暂无快讯电报。');
  }
  lines.push('');

  lines.push('## 六、宏观经济日历');
  lines.push('### 近期已公布数据');
  if (cal.released.length) {
    for (const c of cal.released) {
      lines.push(
        `- [${c.country || '全球'} · ${c.schedule_label}] **${c.title}**：公布值 **${c.actual || '—'}**（预期 ${c.forecast || '—'} / 前值 ${c.previous || '—'}${c.surprise ? ` · ${c.surprise}` : ''}）`,
      );
    }
  } else {
    lines.push('- 近 14 日暂无已公布重点指标记录。');
  }
  lines.push('');
  lines.push('### 未来重点日程');
  if (cal.upcoming.length) {
    for (const c of cal.upcoming) {
      lines.push(
        `- [${c.country || '全球'} · ${c.schedule_label}] **${c.title}**（状态：${c.status}${c.forecast ? ` · 预期 ${c.forecast}` : ''}${c.previous ? ` · 前值 ${c.previous}` : ''}）`,
      );
    }
  } else {
    lines.push('- 近期暂无待公布重点日程。');
  }
  lines.push('');
  lines.push('---');
  lines.push(`口径声明：${meta.data_notes}`);
  return lines.join('\n') + '\n';
}

function buildOpenApiSpec(siteUrl = DEFAULT_SITE_URL) {
  const base = String(siteUrl || DEFAULT_SITE_URL).replace(/\/+$/, '');
  return {
    openapi: '3.1.0',
    info: {
      title: '观潮 · 财经行情、资金量与中文新闻 AI 数据接口',
      version: API_VERSION,
      description:
        '提供最新的沪深两市成交额与较昨日放缩量对比、25 项全球市场行情与已完成日线技术指标、纯中文权威财经/科技/全球要闻、7×24 即时电报、多源共振事件及中美宏观经济日历。公开只读、免鉴权、支持 CORS。',
    },
    servers: [
      {
        url: base,
        description: '观潮线上站点（公开静态 JSON 与 Markdown 接口）',
      },
    ],
    paths: {
      '/api/v1/brief.json': {
        get: {
          operationId: 'getMarketAndNewsBrief',
          summary: '获取最新全量精简快照（行情 + 两市成交额 + 要闻 + 快讯 + 日历）',
          description:
            'AI 首选单次调用接口：一次返回沪深两市成交额及较昨日同刻/全天对比、25 项全球核心资产行情与技术结构、多源共振事件、最新中文财经科技要闻、7×24 电报及近期宏观经济日历。',
          responses: {
            '200': {
              description: '成功返回综合市场与资讯快照',
              content: {
                'application/json': {
                  schema: { type: 'object' },
                },
              },
            },
          },
        },
      },
      '/api/v1/turnover.json': {
        get: {
          operationId: 'getMarketTurnover',
          summary: '查询沪深两市大盘成交额、昨日对比与各指数 20 日相对量比',
          description:
            '返回上证+深证合计成交额（盘中为截至当前分钟累计成交额并与昨日同刻精确对比；收盘后为全天成交额并与昨日全天对比），以及主要指数最新完整日线的 20 日量比。',
          responses: {
            '200': {
              description: '成功返回资金量与成交额对比数据',
              content: {
                'application/json': {
                  schema: { type: 'object' },
                },
              },
            },
          },
        },
      },
      '/api/v1/markets.json': {
        get: {
          operationId: 'getGlobalMarkets',
          summary: '查询 25 项全球股指、波动率、汇率、大宗商品、BTC 与美债收益率及技术面',
          description:
            '返回全部跟踪标的的最新报价、涨跌幅、日内分时高低点摘要、已完成日线技术指标（MA5/20/60、RSI14、MACD、20 日波动率、量比）、近 5 日 K 线及美债 10Y-2Y 利差。',
          responses: {
            '200': {
              description: '成功返回全球市场行情与技术指标',
              content: {
                'application/json': {
                  schema: { type: 'object' },
                },
              },
            },
          },
        },
      },
      '/api/v1/news.json': {
        get: {
          operationId: 'getChineseFinancialNews',
          summary: '查询最新纯中文财经、科技、全球与政策要闻及 7×24 即时快讯',
          description:
            '返回按发布时间倒序排列、已去重的纯中文财经/科技/全球/政策资讯与 7×24 快讯（不含休闲副刊）。',
          responses: {
            '200': {
              description: '成功返回中文财经与科技新闻列表',
              content: {
                'application/json': {
                  schema: { type: 'object' },
                },
              },
            },
          },
        },
      },
      '/api/v1/events.json': {
        get: {
          operationId: 'getTrackedEvents',
          summary: '查询多源共振焦点事件与报道时间线',
          description:
            '返回按多媒体共振度与最新动态排序的事件追踪档案，适合快速把握市场核心叙事脉络。',
          responses: {
            '200': {
              description: '成功返回聚合事件列表',
              content: {
                'application/json': {
                  schema: { type: 'object' },
                },
              },
            },
          },
        },
      },
      '/api/v1/calendar.json': {
        get: {
          operationId: 'getEconomicCalendar',
          summary: '查询中、美及全球重要宏观经济指标公布值与未来日程',
          description:
            '返回近期已公布的宏观经济数据（含实际值、预期值、前值及预期差）以及未来 21 天重要发布与议息日程。',
          responses: {
            '200': {
              description: '成功返回宏观经济日历',
              content: {
                'application/json': {
                  schema: { type: 'object' },
                },
              },
            },
          },
        },
      },
      '/api/v1/index.json': {
        get: {
          operationId: 'getAiApiDirectory',
          summary: '获取观潮 AI 数据接口目录与元数据说明',
          responses: {
            '200': {
              description: '成功返回接口目录',
              content: {
                'application/json': {
                  schema: { type: 'object' },
                },
              },
            },
          },
        },
      },
    },
  };
}

function buildAiArtifacts(data, { siteUrl = DEFAULT_SITE_URL } = {}) {
  const safeData = data && typeof data === 'object' ? data : {};
  return {
    'llms.txt': buildMarkdownBrief(safeData, { full: false, siteUrl }),
    'llms-full.txt': buildMarkdownBrief(safeData, { full: true, siteUrl }),
    'openapi.json': JSON.stringify(buildOpenApiSpec(siteUrl), null, 2) + '\n',
    'api/v1/index.json': JSON.stringify(buildIndexPayload(safeData, siteUrl), null, 2) + '\n',
    'api/v1/brief.json': JSON.stringify(buildBriefPayload(safeData, siteUrl)) + '\n',
    'api/v1/turnover.json': JSON.stringify(buildTurnoverPayload(safeData, siteUrl), null, 2) + '\n',
    'api/v1/markets.json': JSON.stringify(buildMarketsPayload(safeData, siteUrl)) + '\n',
    'api/v1/news.json': JSON.stringify(buildNewsPayload(safeData, siteUrl)) + '\n',
    'api/v1/events.json': JSON.stringify(buildEventsPayload(safeData, siteUrl)) + '\n',
    'api/v1/calendar.json': JSON.stringify(buildCalendarPayload(safeData, siteUrl)) + '\n',
  };
}

function clampLimit(raw, fallback, max = 200) {
  const n = Number.parseInt(String(raw ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : fallback;
}

function queryAiEndpoint(endpointId, data, query = {}, { siteUrl = DEFAULT_SITE_URL } = {}) {
  const safeData = data && typeof data === 'object' ? data : {};
  const q = query && typeof query === 'object' ? query : {};

  if (endpointId === 'llms.txt') {
    return {
      contentType: 'text/plain; charset=utf-8',
      body: buildMarkdownBrief(safeData, { full: false, siteUrl }),
    };
  }
  if (endpointId === 'llms-full.txt') {
    return {
      contentType: 'text/plain; charset=utf-8',
      body: buildMarkdownBrief(safeData, { full: true, siteUrl }),
    };
  }
  if (endpointId === 'openapi.json') {
    return {
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(buildOpenApiSpec(siteUrl), null, 2) + '\n',
    };
  }
  if (endpointId === 'index') {
    return {
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(buildIndexPayload(safeData, siteUrl), null, 2) + '\n',
    };
  }
  if (endpointId === 'brief') {
    return {
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(buildBriefPayload(safeData, siteUrl)) + '\n',
    };
  }
  if (endpointId === 'turnover') {
    return {
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(buildTurnoverPayload(safeData, siteUrl), null, 2) + '\n',
    };
  }
  if (endpointId === 'markets') {
    const payload = buildMarketsPayload(safeData, siteUrl);
    let list = payload.markets;
    if (q.region) {
      const region = String(q.region).trim().toLowerCase();
      list = list.filter((m) => String(m.region || '').toLowerCase().includes(region));
    }
    if (q.asset_class) {
      const ac = String(q.asset_class).trim().toLowerCase();
      list = list.filter((m) => String(m.asset_class || '').toLowerCase() === ac);
    }
    if (q.ids) {
      const wanted = new Set(
        String(q.ids)
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
      );
      if (wanted.size) {
        list = list.filter(
          (m) => wanted.has(String(m.id).toLowerCase()) || wanted.has(String(m.symbol || '').toLowerCase()),
        );
      }
    }
    return {
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({ ...payload, count: list.length, markets: list }) + '\n',
    };
  }
  if (endpointId === 'news') {
    const includeLeisure = q.include_leisure === '1' || q.include_leisure === 'true';
    let rows = selectChineseNews(safeData, { includeLeisure });
    if (q.category && q.category !== '全部' && q.category !== 'all') {
      const cat = String(q.category).trim();
      rows = rows.filter((n) => n.category === cat);
    }
    if (q.kind && q.kind !== 'all') {
      const kind = String(q.kind).trim();
      rows = rows.filter((n) => (n.kind || 'headline') === kind);
    }
    if (q.source) {
      const src = String(q.source).trim().toLowerCase();
      rows = rows.filter((n) => String(n.source || '').toLowerCase().includes(src));
    }
    if (q.q) {
      const kw = String(q.q).trim().toLowerCase();
      rows = rows.filter((n) =>
        `${n.title || ''} ${n.summary || ''} ${n.source || ''}`.toLowerCase().includes(kw),
      );
    }
    const limit = clampLimit(q.limit, 120, 200);
    const items = rows.slice(0, limit).map((n) => formatNewsItem(n, { maxSummary: 300 }));
    const counts = {};
    for (const item of items) counts[item.category] = (counts[item.category] || 0) + 1;
    return {
      contentType: 'application/json; charset=utf-8',
      body:
        JSON.stringify({
          meta: buildMeta(safeData, siteUrl),
          count: items.length,
          category_counts: counts,
          items,
        }) + '\n',
    };
  }
  if (endpointId === 'events') {
    let events = formatEvents(safeData, { limit: 100, timelineLimit: 6 });
    if (q.category && q.category !== '全部' && q.category !== 'all') {
      const cat = String(q.category).trim();
      events = events.filter((e) => e.category === cat);
    }
    if (q.min_sources) {
      const minS = Number.parseInt(String(q.min_sources), 10);
      if (Number.isFinite(minS) && minS > 1) events = events.filter((e) => e.source_count >= minS);
    }
    if (q.q) {
      const kw = String(q.q).trim().toLowerCase();
      events = events.filter((e) =>
        `${e.title || ''} ${e.latest_summary || ''}`.toLowerCase().includes(kw),
      );
    }
    const limit = clampLimit(q.limit, 45, 100);
    const sliced = events.slice(0, limit);
    return {
      contentType: 'application/json; charset=utf-8',
      body:
        JSON.stringify({
          meta: buildMeta(safeData, siteUrl),
          count: sliced.length,
          events: sliced,
        }) + '\n',
    };
  }
  if (endpointId === 'calendar') {
    const refNow = Date.parse(safeData.generated_at || '') || Date.now();
    const rawRows = (safeData.calendar || []).filter(
      (c) => c && c.title && HomeFeed.chinese({ title: c.title }),
    );
    const country = q.country && q.country !== 'all' ? String(q.country).trim() : '全部';
    const search = q.q ? String(q.q).trim() : '';
    const limit = clampLimit(q.limit, 50, 150);
    if (q.mode && ['today', 'released', 'upcoming'].includes(String(q.mode))) {
      const mode = String(q.mode);
      const rows = Calendar.select(rawRows, { mode, country, query: search }, refNow)
        .slice(0, limit)
        .map((c) => formatCalendarRow(c, refNow));
      return {
        contentType: 'application/json; charset=utf-8',
        body:
          JSON.stringify({
            meta: buildMeta(safeData, siteUrl),
            mode,
            count: rows.length,
            items: rows,
          }) + '\n',
      };
    }
    let released = Calendar.select(rawRows, { mode: 'released', country, query: search }, refNow)
      .filter((c) => {
        const t = Date.parse(c.scheduled_at || c.date || '');
        return !Number.isFinite(t) || t >= refNow - 14 * 86400000;
      })
      .slice(0, limit)
      .map((c) => formatCalendarRow(c, refNow));
    let upcoming = Calendar.select(rawRows, { mode: 'upcoming', country, query: search }, refNow)
      .filter((c) => {
        const t = Date.parse(c.scheduled_at || c.date || '');
        return !Number.isFinite(t) || t <= refNow + 21 * 86400000;
      })
      .slice(0, limit)
      .map((c) => formatCalendarRow(c, refNow));
    return {
      contentType: 'application/json; charset=utf-8',
      body:
        JSON.stringify({
          meta: buildMeta(safeData, siteUrl),
          released_count: released.length,
          upcoming_count: upcoming.length,
          released,
          upcoming,
        }) + '\n',
    };
  }
  return null;
}

module.exports = {
  API_VERSION,
  DEFAULT_SITE_URL,
  formatBeijingTime,
  formatTurnover,
  buildAiArtifacts,
  queryAiEndpoint,
  buildOpenApiSpec,
};
