import { createRequire } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PUBLIC_FILES, resolvePublicRoute } from './server-routes.ts';

const require = createRequire(import.meta.url);
const { DASHBOARD } = require('../scripts/site_artifacts.cjs') as { DASHBOARD: readonly string[] };

test('resolves root and rail entry paths cleanly', () => {
  assert.deepEqual(resolvePublicRoute('/'), {
    kind: 'file',
    target: 'index.html',
    cacheControl: 'no-cache',
  });
  assert.deepEqual(resolvePublicRoute('/rail'), {
    kind: 'redirect',
    target: '/rail/',
    cacheControl: 'no-cache',
  });
  assert.deepEqual(resolvePublicRoute('/rail/'), {
    kind: 'file',
    target: 'rail/index.html',
    cacheControl: 'no-cache',
  });
  assert.equal(resolvePublicRoute('/rail-city/')?.kind, 'rail-city-bridge');
});

test('serves the metro demo without exposing other files', () => {
  assert.equal(resolvePublicRoute('/metro')?.target, '/metro/');
  assert.equal(resolvePublicRoute('/metro/')?.target, 'metro/index.html');
  assert.equal(resolvePublicRoute('/metro/index.html')?.kind, 'file');
  assert.equal(resolvePublicRoute('/metro/draft.html'), null);
});

test('allows all validated dashboard public assets and fresh snapshot JSON', () => {
  for (const file of PUBLIC_FILES) {
    const resolved = resolvePublicRoute('/' + file);
    assert.ok(resolved, `expected /${file} to resolve`);
    assert.equal(resolved.kind, 'file');
    assert.equal(resolved.target, file);
  }
  assert.equal(
    resolvePublicRoute('/data/dashboard.json')?.cacheControl,
    'no-cache, no-store, must-revalidate',
  );
  assert.deepEqual(resolvePublicRoute('/data/dashboard-core.json'), {
    kind: 'dashboard-core',
    target: 'data/dashboard.json',
    cacheControl: 'no-cache, no-store, must-revalidate',
  });
});

test('resolves AI endpoints (/llms.txt, /openapi.json, /api/v1/*) cleanly', () => {
  assert.deepEqual(resolvePublicRoute('/llms.txt'), {
    kind: 'ai-api',
    target: 'llms.txt',
    cacheControl: 'no-cache, no-store, must-revalidate',
  });
  assert.deepEqual(resolvePublicRoute('/llms-full.txt'), {
    kind: 'ai-api',
    target: 'llms-full.txt',
    cacheControl: 'no-cache, no-store, must-revalidate',
  });
  assert.equal(resolvePublicRoute('/openapi.json')?.kind, 'ai-api');
  assert.equal(resolvePublicRoute('/api/v1')?.target, 'index');
  assert.equal(resolvePublicRoute('/api/v1/')?.target, 'index');
  for (const name of ['index', 'brief', 'pulse', 'turnover', 'markets', 'news', 'events', 'calendar']) {
    assert.deepEqual(resolvePublicRoute(`/api/v1/${name}`), {
      kind: 'ai-api',
      target: name,
      cacheControl: 'no-cache, no-store, must-revalidate',
    });
    assert.deepEqual(resolvePublicRoute(`/api/v1/${name}.json`), {
      kind: 'ai-api',
      target: name,
      cacheControl: 'no-cache, no-store, must-revalidate',
    });
  }
  assert.equal(resolvePublicRoute('/api/v1/unknown'), null);
  assert.equal(resolvePublicRoute('/api/v1/unknown.json'), null);
});

test('blocks internal source files, scripts, dotfiles, and path traversal', () => {
  const blocked = [
    '/server.ts',
    '/package.json',
    '/tsconfig.json',
    '/.env',
    '/.git/config',
    '/scripts/update_data.py',
    '/scripts/site_artifacts.cjs',
    '/scripts/ai_api.cjs',
    '/../package.json',
    '/%2e%2e/package.json',
    '/%E0%A4%A',
  ];
  for (const candidate of blocked) {
    assert.equal(resolvePublicRoute(candidate), null, `expected ${candidate} to be blocked`);
  }
});

test('keeps server PUBLIC_FILES strictly aligned with site_artifacts DASHBOARD manifest', () => {
  assert.deepEqual([...PUBLIC_FILES].sort(), [...DASHBOARD].sort());
});
