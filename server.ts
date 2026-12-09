import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { resolvePublicRoute } from './src/server-routes.ts';

const require = createRequire(import.meta.url);
const { buildCoreSnapshot } = require('./scripts/site_artifacts.cjs') as {
  buildCoreSnapshot: (data: unknown) => unknown;
};
const { DEFAULT_SITE_URL, queryAiEndpoint } = require('./scripts/ai_api.cjs') as {
  DEFAULT_SITE_URL: string;
  queryAiEndpoint: (
    endpointId: string,
    data: unknown,
    query: Record<string, unknown>,
    options?: { siteUrl?: string },
  ) => { contentType: string; body: string } | null;
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT) || 3000;
const host = '0.0.0.0';
let cachedSnapshotMtime = -1;
let cachedSnapshotData: unknown = null;
let cachedCoreJson = '';

function loadDashboardSnapshot(): { data: unknown; coreJson: string } {
  const fullPath = path.join(__dirname, 'data/dashboard.json');
  const stat = fs.statSync(fullPath);
  if (stat.mtimeMs !== cachedSnapshotMtime || !cachedSnapshotData || !cachedCoreJson) {
    const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    cachedSnapshotData = raw;
    cachedCoreJson = JSON.stringify(buildCoreSnapshot(raw));
    cachedSnapshotMtime = stat.mtimeMs;
  }
  return { data: cachedSnapshotData, coreJson: cachedCoreJson };
}

function resolveRequestSiteUrl(req: express.Request): string {
  const hostHeader = req.get('host') || '';
  if (/^[a-zA-Z0-9.:-]+$/.test(hostHeader)) {
    const proto = req.get('x-forwarded-proto') === 'https' ? 'https' : req.protocol || 'http';
    return `${proto}://${hostHeader}`;
  }
  return DEFAULT_SITE_URL;
}

app.disable('x-powered-by');

app.use((req, res, next) => {
  const isCorsPublic =
    req.path === '/api/health' ||
    req.path.startsWith('/api/v1') ||
    req.path === '/llms.txt' ||
    req.path === '/llms-full.txt' ||
    req.path === '/openapi.json';
  if (isCorsPublic) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).type('text/plain; charset=utf-8').send('Method Not Allowed');
    return;
  }

  const resolved = resolvePublicRoute(req.path);
  if (!resolved) {
    next();
    return;
  }

  res.setHeader('Cache-Control', resolved.cacheControl);

  if (resolved.kind === 'redirect') {
    const suffix = req.url.slice(req.path.length);
    res.redirect(302, resolved.target + suffix);
    return;
  }

  if (resolved.kind === 'rail-city-bridge') {
    res
      .status(200)
      .type('text/html; charset=utf-8')
      .send(
        `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>轨道都市 · 独立游戏站</title><style>body{font-family:system-ui,-apple-system,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1.25rem;line-height:1.65;color:#182026}a{color:#0f52ba}</style></head><body><h1>轨道都市 · 游戏实验场</h1><p>轨道都市已迁移至独立仓库 <code>xxbo/rail-city</code> 独立部署。</p><p><a href="${resolved.target}" target="_blank" rel="noopener noreferrer">在新标签页打开线上版轨道都市 ↗</a> · <a href="/#/overview">返回观潮首页</a></p></body></html>`,
      );
    return;
  }

  if (resolved.kind === 'dashboard-core') {
    try {
      const { coreJson } = loadDashboardSnapshot();
      res.status(200).type('application/json; charset=utf-8').send(coreJson);
    } catch (err) {
      next(err);
    }
    return;
  }

  if (resolved.kind === 'ai-api') {
    try {
      const { data } = loadDashboardSnapshot();
      const result = queryAiEndpoint(resolved.target, data, req.query as Record<string, unknown>, {
        siteUrl: resolveRequestSiteUrl(req),
      });
      if (!result) {
        next();
        return;
      }
      res.status(200).type(result.contentType).send(result.body);
    } catch (err) {
      next(err);
    }
    return;
  }

  res.sendFile(path.join(__dirname, resolved.target), (err) => {
    if (err && !res.headersSent) {
      next(err);
    }
  });
});

app.use((_req, res) => {
  res.status(404).type('text/plain; charset=utf-8').send('Not Found');
});

app.listen(port, host, () => {
  console.log(`Server listening on http://${host}:${port}`);
});
