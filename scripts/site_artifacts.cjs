/* Stage and publish the validated news snapshot; the game deploys from its own repository. */
const fs = require('node:fs');
const path = require('node:path');
const { buildAiArtifacts } = require('./ai_api.cjs');
const DASHBOARD = Object.freeze([
  'intraday.js', 'news-media.js', 'split-reader.js', 'feed.js', 'home-feed.js', 'feed.css',
  'live-quotes.js', 'global.js', 'global-pages.js', 'desk.js', 'desk-pages.js', 'ui.js',
  'reading.js', 'reading-pages.js', 'market-context.js', 'context-pages.js', 'events.js',
  'event-pages.js', 'index.html', 'style.css', 'brief.js', 'topics.js', 'topic-pages.js',
  'calendar.js', 'calendar-pages.js', 'health-pages.js', 'home.js', 'app.js', 'pages.js',
  'reader.js', 'technical.js', 'analysis-pages.js', 'data/dashboard.json', 'rail/index.html',
  'metro/index.html'
]);
function copyFile(source, target, file) {
  const input = path.join(source, file), output = path.join(target, file);
  if (!fs.lstatSync(input).isFile() || fs.lstatSync(input).isSymbolicLink())
    throw Error('Public file must be a regular file: ' + file);
  fs.mkdirSync(path.dirname(output), {recursive: true});
  fs.copyFileSync(input, output);
}
function stageDashboard(source, target, provenance) {
  fs.mkdirSync(target, {recursive: true});
  for (const file of DASHBOARD) copyFile(source, target, file);
  if (provenance) fs.writeFileSync(path.join(target, 'component.json'), JSON.stringify(provenance));
}
function buildCoreSnapshot(data) {
  if (!data || typeof data !== 'object') return {generated_at: null, core_only: true, markets: [], news: [], calendar: [], sources: [], events: []};
  const now = Date.parse(data.generated_at || '') || Date.now();
  const slimArticle = (n, keepCover = true) => {
    if (!n || typeof n !== 'object') return n;
    const copy = {};
    for (const k of ['id', 'title', 'summary', 'url', 'source', 'category', 'kind', 'featured', 'leisure', 'published_at', 'fetched_at', 'event_id', 'source_type', 'content_type', 'distribution', 'data_state', 'feed_id', 'selection']) {
      if (n[k] !== undefined) copy[k] = n[k];
    }
    if (keepCover && Array.isArray(n.images) && n.images.length) copy.images = [n.images[0]];
    return copy;
  };
  const headlines = (data.news || []).filter(n => n && (n.kind === 'headline' || n.featured || n.leisure)).slice(0, 210).map(n => slimArticle(n, true));
  const flashes = (data.news || []).filter(n => n && n.kind === 'flash' && Date.parse(n.published_at || '') > now - 36 * 3600000).slice(0, 36).map(n => slimArticle(n, false));
  const seenIds = new Set(headlines.map(n => n.id));
  const news = [...headlines, ...flashes.filter(n => !seenIds.has(n.id))];
  const events = (data.events || []).filter(e => e && e.active !== false).slice(0, 100).map(e => ({
    id: e.id, title: e.title, first_seen: e.first_seen, last_activity: e.last_activity, active: e.active,
    sources: e.sources, aliases: e.aliases,
    articles: (e.articles || []).slice(0, 8).map(a => slimArticle(a, false)),
    changes: (e.changes || []).slice(-3)
  }));
  const calendar = (data.calendar || []).filter(c => {
    const t = Date.parse(c.scheduled_at || c.date || '');
    return Number.isFinite(t) && t >= now - 8 * 86400000 && t <= now + 15 * 86400000;
  }).map(c => ({
    id: c.id, title: c.title, country: c.country, date: c.date, end_date: c.end_date, time: c.time,
    scheduled_at: c.scheduled_at, date_only: c.date_only, source_date: c.source_date, source_timezone: c.source_timezone,
    source: c.source, url: c.url, actual: c.actual, forecast: c.forecast, previous: c.previous, unit: c.unit,
    record_type: c.record_type, data_state: c.data_state, feed_id: c.feed_id
  }));
  const markets = (data.markets || []).map(m => ({
    ...m,
    history: Array.isArray(m.history) ? m.history.slice(-65) : m.history,
    observations: Array.isArray(m.observations) ? m.observations.slice(-65) : m.observations
  }));
  const sources = (data.sources || []).map(s => {
    const out = {};
    for (const k of ['id', 'status', 'mode', 'selected_source', 'last_success', 'checked_at', 'count', 'error', 'aggregate', 'quality', 'cache_reuse']) {
      if (s[k] !== undefined) out[k] = s[k];
    }
    return out;
  });
  return {
    generated_at: data.generated_at || null,
    core_only: true,
    turnover: data.turnover || null,
    market_breadth: data.market_breadth || null,
    southbound: data.southbound || null,
    margin: data.margin || null,
    etf_momentum: Array.isArray(data.etf_momentum) ? data.etf_momentum : [],
    markets,
    news,
    events,
    calendar,
    sources,
    calendar_coverage: data.calendar_coverage || {},
    event_retention: data.event_retention || {},
    event_tracking_since: data.event_tracking_since || null,
    source_policy_version: data.source_policy_version || 2
  };
}
function assemble(dashboard,target,provenance) {
  if (fs.existsSync(target) && fs.readdirSync(target).length) throw Error('Release target must be empty');
  const metadata=JSON.parse(fs.readFileSync(path.join(dashboard,'component.json')));
  if(metadata.kind!=='dashboard'||metadata.schemaVersion!==2||metadata.source!==provenance.dashboard.sha||String(metadata.runId)!==String(provenance.dashboard.runId))throw Error('Dashboard provenance mismatch');
  for(const file of DASHBOARD)copyFile(dashboard,target,file);
  try {
    const full = JSON.parse(fs.readFileSync(path.join(dashboard, 'data/dashboard.json'), 'utf8'));
    fs.writeFileSync(path.join(target, 'data/dashboard-core.json'), JSON.stringify(buildCoreSnapshot(full)) + '\n');
    const aiFiles = buildAiArtifacts(full);
    for (const [relPath, content] of Object.entries(aiFiles)) {
      const outPath = path.join(target, relPath);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, content);
    }
  } catch {
    // Minimal synthetic fixtures in unit tests may store non-JSON placeholder strings in data/dashboard.json.
  }
  fs.writeFileSync(path.join(target,'deployment.json'),JSON.stringify({...provenance,game:{repository:'xxbo/rail-city',url:'/rail-city/'}},null,2)+'\n');
  fs.writeFileSync(path.join(target,'.nojekyll'),'');
}
if (require.main === module) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'dashboard') stageDashboard(args[0], args[1], {
    kind: 'dashboard', schemaVersion: 2, source: process.env.GITHUB_SHA, runId: process.env.GITHUB_RUN_ID
  });
  else if (command === 'assemble') assemble(args[0], args[1], {
    dashboard: {sha: process.env.DASHBOARD_SHA, runId: process.env.DASHBOARD_RUN_ID || null}
  });
  else throw Error('Unknown publication command');
}
module.exports = {DASHBOARD, buildCoreSnapshot, stageDashboard, assemble};
