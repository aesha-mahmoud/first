// Unit tests with fake db/cache: no Postgres or Redis needed, so they run in any CI job.
const { test } = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app');

const baseConfig = { version: 'test', color: 'green', failRate: 0, delayMs: 0 };

function fakes({ dbUp = true, cacheUp = true } = {}) {
  const notes = [];
  const db = {
    query: async (sql, params) => {
      if (!dbUp) throw new Error('db down');
      if (sql.startsWith('INSERT')) {
        const row = { id: notes.length + 1, text: params[0], created_at: new Date().toISOString() };
        notes.push(row);
        return { rows: [row] };
      }
      if (sql.startsWith('SELECT id')) return { rows: [...notes].reverse() };
      return { rows: [{ '?column?': 1 }] };
    },
  };
  let visits = 0;
  const cache = {
    ping: async () => { if (!cacheUp) throw new Error('redis down'); return 'PONG'; },
    incr: async () => ++visits,
  };
  return { db, cache };
}

async function withServer(app, fn) {
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}

test('liveness is always ok', async () => {
  await withServer(createApp({ ...fakes({ dbUp: false }), config: baseConfig }), async (base) => {
    const r = await fetch(`${base}/healthz`);
    assert.strictEqual(r.status, 200);
  });
});

test('readiness fails when a dependency is down', async () => {
  await withServer(createApp({ ...fakes({ cacheUp: false }), config: baseConfig }), async (base) => {
    const r = await fetch(`${base}/readyz`);
    assert.strictEqual(r.status, 503);
    assert.strictEqual((await r.json()).checks.redis, 'redis down');
  });
});

test('version reports version and colour', async () => {
  await withServer(createApp({ ...fakes(), config: baseConfig }), async (base) => {
    const body = await (await fetch(`${base}/api/version`)).json();
    assert.strictEqual(body.version, 'test');
    assert.strictEqual(body.color, 'green');
  });
});

test('notes can be created and listed; empty text is rejected', async () => {
  await withServer(createApp({ ...fakes(), config: baseConfig }), async (base) => {
    const bad = await fetch(`${base}/api/notes`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: ' ' }) });
    assert.strictEqual(bad.status, 400);
    const ok = await fetch(`${base}/api/notes`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'hello k8s' }) });
    assert.strictEqual(ok.status, 201);
    const list = await (await fetch(`${base}/api/notes`)).json();
    assert.strictEqual(list[0].text, 'hello k8s');
  });
});

test('FAIL_RATE=1 makes every /api call fail, but probes still pass', async () => {
  await withServer(createApp({ ...fakes(), config: { ...baseConfig, failRate: 1 } }), async (base) => {
    assert.strictEqual((await fetch(`${base}/api/version`)).status, 500);
    assert.strictEqual((await fetch(`${base}/healthz`)).status, 200);
  });
});

test('metrics endpoint exposes request counters', async () => {
  await withServer(createApp({ ...fakes(), config: baseConfig }), async (base) => {
    await fetch(`${base}/api/version`);
    const text = await (await fetch(`${base}/metrics`)).text();
    assert.match(text, /http_requests_total\{method="GET",route="\/api\/version",code="200"\} 1/);
  });
});
