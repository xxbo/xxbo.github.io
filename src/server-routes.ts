export const PUBLIC_FILES: ReadonlySet<string> = new Set([
  'intraday.js',
  'news-media.js',
  'split-reader.js',
  'feed.js',
  'home-feed.js',
  'feed.css',
  'live-quotes.js',
  'global.js',
  'global-pages.js',
  'desk.js',
  'desk-pages.js',
  'ui.js',
  'reading.js',
  'reading-pages.js',
  'market-context.js',
  'context-pages.js',
  'events.js',
  'event-pages.js',
  'index.html',
  'style.css',
  'brief.js',
  'topics.js',
  'topic-pages.js',
  'calendar.js',
  'calendar-pages.js',
  'health-pages.js',
  'home.js',
  'app.js',
  'pages.js',
  'reader.js',
  'technical.js',
  'analysis-pages.js',
  'data/dashboard.json',
  'rail/index.html',
  'metro/index.html',
]);

export interface ResolvedRoute {
  kind: 'file' | 'redirect' | 'rail-city-bridge' | 'dashboard-core' | 'ai-api';
  target: string;
  cacheControl: string;
}

const AI_API_ENDPOINTS: ReadonlySet<string> = new Set([
  'index',
  'brief',
  'pulse',
  'turnover',
  'markets',
  'news',
  'events',
  'calendar',
]);

export function resolvePublicRoute(rawPathname: string): ResolvedRoute | null {
  if (!rawPathname || !rawPathname.startsWith('/')) {
    return null;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }

  if (decoded.includes('\0') || decoded.includes('\\') || decoded.includes('..')) {
    return null;
  }

  if (decoded === '/') {
    return {
      kind: 'file',
      target: 'index.html',
      cacheControl: 'no-cache',
    };
  }

  if (decoded === '/rail' || decoded === '/metro') {
    return {
      kind: 'redirect',
      target: decoded + '/',
      cacheControl: 'no-cache',
    };
  }

  if (decoded === '/rail/' || decoded === '/metro/') {
    return {
      kind: 'file',
      target: decoded.slice(1) + 'index.html',
      cacheControl: 'no-cache',
    };
  }

  if (decoded === '/rail-city' || decoded === '/rail-city/') {
    return {
      kind: 'rail-city-bridge',
      target: 'https://xxbo.github.io/rail-city/',
      cacheControl: 'no-cache',
    };
  }

  if (decoded === '/data/dashboard-core.json') {
    return {
      kind: 'dashboard-core',
      target: 'data/dashboard.json',
      cacheControl: 'no-cache, no-store, must-revalidate',
    };
  }

  if (decoded === '/llms.txt' || decoded === '/llms-full.txt') {
    return {
      kind: 'ai-api',
      target: decoded.slice(1),
      cacheControl: 'no-cache, no-store, must-revalidate',
    };
  }

  if (decoded === '/openapi.json') {
    return {
      kind: 'ai-api',
      target: 'openapi.json',
      cacheControl: 'public, max-age=300, must-revalidate',
    };
  }

  if (decoded === '/api/v1' || decoded === '/api/v1/') {
    return {
      kind: 'ai-api',
      target: 'index',
      cacheControl: 'no-cache, no-store, must-revalidate',
    };
  }

  const aiMatch = /^\/api\/v1\/([a-z]+)(?:\.json)?$/.exec(decoded);
  if (aiMatch && AI_API_ENDPOINTS.has(aiMatch[1])) {
    return {
      kind: 'ai-api',
      target: aiMatch[1],
      cacheControl: 'no-cache, no-store, must-revalidate',
    };
  }

  const relativePath = decoded.replace(/^\/+/, '');
  if (!PUBLIC_FILES.has(relativePath)) {
    return null;
  }

  const cacheControl =
    relativePath === 'data/dashboard.json' || relativePath.endsWith('.html')
      ? 'no-cache, no-store, must-revalidate'
      : 'public, max-age=0, must-revalidate';

  return {
    kind: 'file',
    target: relativePath,
    cacheControl,
  };
}
