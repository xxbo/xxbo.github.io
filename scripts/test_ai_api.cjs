'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  API_VERSION,
  buildAiArtifacts,
  queryAiEndpoint,
  formatTurnover,
} = require('./ai_api.cjs');
const HomeFeed = require('../feed.js');

const root = path.resolve(__dirname, '..');
const realData = JSON.parse(fs.readFileSync(path.join(root, 'data/dashboard.json'), 'utf8'));

// 1. Validate full artifact generation on real production snapshot
const artifacts = buildAiArtifacts(realData, { siteUrl: 'https://xxbo.github.io' });
const expectedFiles = [
  'llms.txt',
  'llms-full.txt',
  'openapi.json',
  'api/v1/index.json',
  'api/v1/brief.json',
  'api/v1/turnover.json',
  'api/v1/markets.json',
  'api/v1/news.json',
  'api/v1/events.json',
  'api/v1/calendar.json',
];
assert.deepEqual(Object.keys(artifacts).sort(), expectedFiles.sort());

// Token-efficiency bounds
assert(
  Buffer.byteLength(artifacts['llms.txt'], 'utf8') < 60 * 1024,
  'llms.txt must stay compact (<60 KB) for single-pass LLM web fetch',
);
assert(
  Buffer.byteLength(artifacts['api/v1/brief.json'], 'utf8') < 160 * 1024,
  'api/v1/brief.json must stay compact (<160 KB)',
);
assert(artifacts['llms.txt'].includes('## 一、沪深两市资金量（大盘成交额）'));
assert(artifacts['llms.txt'].includes('https://xxbo.github.io/api/v1/brief.json'));

// OpenAPI 3.1 validation
const openapi = JSON.parse(artifacts['openapi.json']);
assert.equal(openapi.openapi, '3.1.0');
assert.equal(openapi.info.version, API_VERSION);
assert.equal(openapi.servers[0].url, 'https://xxbo.github.io');
for (const p of [
  '/api/v1/brief.json',
  '/api/v1/turnover.json',
  '/api/v1/markets.json',
  '/api/v1/news.json',
  '/api/v1/events.json',
  '/api/v1/calendar.json',
  '/api/v1/index.json',
]) {
  assert(openapi.paths[p]?.get?.operationId, `missing OpenAPI GET operation for ${p}`);
}

// Brief & Markets structure validation
const brief = JSON.parse(artifacts['api/v1/brief.json']);
assert.equal(brief.meta.language, 'zh-CN');
assert.equal(brief.meta.timezone, 'Asia/Shanghai');
assert(brief.markets.length >= 20, 'expected global markets in brief.json');
const sh = brief.markets.find((m) => m.id === 'sh000001');
assert(sh && Number.isFinite(sh.price), 'expected sh000001 quote');
assert(sh.technical && typeof sh.technical.stage === 'string', 'expected pre-computed technical stage');
const us10y = brief.markets.find((m) => m.id === 'rateUS10Y');
if (us10y) {
  assert.equal(us10y.asset_class, 'rates');
  assert(!('technical' in us10y), 'rates must not fabricate stock technical indicators');
}

// Verify pure-Chinese news & zero leisure leakage in financial news endpoints
const newsPayload = JSON.parse(artifacts['api/v1/news.json']);
assert(newsPayload.items.length > 0, 'expected Chinese news items');
for (const item of newsPayload.items) {
  assert(HomeFeed.chinese(item), `non-Chinese item leaked into news.json: ${item.title}`);
  assert(!('reader_text' in item), 'news.json must omit bulky full-article reader_text');
}

// 2. Validate intraday vs closed turnover formatting
const intradayTurnover = formatTurnover({
  date: '2026-12-08',
  previous_date: '2026-12-07',
  time: '10:35',
  closed: false,
  total: 865000000000,
  sh_total: 382000000000,
  sz_total: 483000000000,
  previous_same_time: 790000000000,
  previous_total: 1580000000000,
  delta: 75000000000,
  delta_pct: 9.4937,
  source: '腾讯财经',
});
assert.equal(intradayTurnover.available, true);
assert.equal(intradayTurnover.comparison_basis, '较昨日同刻');
assert.equal(intradayTurnover.direction, '放量');
assert(intradayTurnover.summary_text.includes('较昨日同刻放量 750 亿元（+9.49%）'));
assert(intradayTurnover.summary_text.includes('昨日全天 1.58 万亿元'));

const closedTurnover = formatTurnover({
  date: '2026-12-08',
  previous_date: '2026-12-07',
  time: '15:00',
  closed: true,
  total: 1560000000000,
  sh_total: 740000000000,
  sz_total: 820000000000,
  previous_same_time: 1580000000000,
  previous_total: 1580000000000,
  delta: -20000000000,
  delta_pct: -1.2658,
});
assert.equal(closedTurnover.comparison_basis, '较昨日全天');
assert.equal(closedTurnover.direction, '缩量');
assert(closedTurnover.summary_text.includes('较昨日全天缩量 200 亿元（-1.27%）'));

// 3. Validate strict exclusion of English & leisure items + dynamic query filters
const synthetic = {
  generated_at: '2026-12-08T07:00:00Z',
  turnover: null,
  markets: realData.markets.slice(0, 6),
  news: [
    {
      id: 'zh-fin-1',
      title: '央行开展逆回购操作维护流动性合理充裕',
      summary: '今日公开市场操作净投放资金。',
      category: '金融',
      kind: 'headline',
      source: '财联社',
      published_at: '2026-12-08T06:30:00Z',
      url: 'https://example.com/1',
    },
    {
      id: 'zh-flash-1',
      title: '沪深两市午盘成交额突破万亿元',
      summary: '盘面交投活跃。',
      category: '金融',
      kind: 'flash',
      source: '东方财富快讯',
      published_at: '2026-12-08T06:45:00Z',
      url: 'https://example.com/2',
    },
    {
      id: 'en-leak-1',
      title: 'Federal Reserve holds interest rates steady amid inflation debate',
      summary: 'English article should never appear.',
      category: '金融',
      kind: 'headline',
      source: 'ExampleEN',
      published_at: '2026-12-08T06:50:00Z',
      url: 'https://example.com/en',
    },
    {
      id: 'leisure-1',
      title: '周末独立游戏设计漫谈与配乐赏析',
      summary: '休闲文章默认不进入财经接口。',
      category: '游戏',
      kind: 'headline',
      leisure: true,
      source: '机核',
      published_at: '2026-12-08T06:55:00Z',
      url: 'https://example.com/leisure',
    },
  ],
  events: [
    {
      id: 'ev-1',
      title: '央行公开市场操作与流动性观察',
      category: '金融',
      active: true,
      articles: [
        { id: 'zh-fin-1', title: '央行开展逆回购操作维护流动性合理充裕', source: '财联社', published_at: '2026-12-08T06:30:00Z' },
        { id: 'zh-flash-1', title: '公开市场延续稳健操作', source: '华尔街见闻', published_at: '2026-12-08T06:20:00Z' },
      ],
    },
  ],
  calendar: [
    {
      id: 'cal-1',
      title: '中国11月CPI同比',
      country: '中国',
      date: '2026-12-08',
      time: '09:30',
      scheduled_at: '2026-12-08T01:30:00Z',
      actual: '0.6',
      forecast: '0.5',
      previous: '0.3',
      unit: '%',
      source: '国家统计局',
    },
  ],
  sources: [],
};

const filteredNews = JSON.parse(queryAiEndpoint('news', synthetic, { kind: 'flash' }).body);
assert.equal(filteredNews.count, 1);
assert.equal(filteredNews.items[0].id, 'zh-flash-1');

const allFinancialNews = JSON.parse(queryAiEndpoint('news', synthetic, {}).body);
assert.deepEqual(
  allFinancialNews.items.map((x) => x.id),
  ['zh-flash-1', 'zh-fin-1'],
  'English and leisure items must be excluded',
);

const filteredMarkets = JSON.parse(
  queryAiEndpoint('markets', realData, { ids: 'sh000001,usSPX' }).body,
);
assert.equal(filteredMarkets.count, 2);

const filteredEvents = JSON.parse(
  queryAiEndpoint('events', synthetic, { min_sources: '2' }).body,
);
assert.equal(filteredEvents.count, 1);
assert.equal(filteredEvents.events[0].source_count, 2);

const filteredCal = JSON.parse(
  queryAiEndpoint('calendar', synthetic, { country: '中国', mode: 'released' }).body,
);
assert.equal(filteredCal.count, 1);
assert(filteredCal.items[0].surprise.includes('+0.1'));

assert.equal(queryAiEndpoint('nonexistent', synthetic, {}), null);

console.log('AI API checks: llms.txt, OpenAPI 3.1, turnover comparison, technical metrics, Chinese-only filtering, and query filters passed.');
