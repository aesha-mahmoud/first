// Express app factory. Dependencies (db, cache) are passed in so tests can use fakes.
const express = require('express');
const os = require('os');
const client = require('prom-client');

function createApp({ db, cache, config }) {
  const app = express();
  app.use(express.json());

  // ---- Prometheus metrics (used by Grafana and by Argo Rollouts analysis) ----
  const register = new client.Registry();
  client.collectDefaultMetrics({ register });
  const httpRequests = new client.Counter({
    name: 'http_requests_total',
    help: 'HTTP requests by route and status code',
    labelNames: ['method', 'route', 'code'],
    registers: [register],
  });
  const httpDuration = new client.Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request duration in seconds',
    labelNames: ['method', 'route', 'code'],
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [register],
  });
  app.use((req, res, next) => {
    const end = httpDuration.startTimer();
    res.on('finish', () => {
      const route = req.route ? req.route.path : 'unmatched';
      const labels = { method: req.method, route, code: String(res.statusCode) };
      httpRequests.inc(labels);
      end(labels);
    });
    next();
  });

  // ---- Failure simulation for canary / rollback drills (off by default) ----
  // FAIL_RATE=0.2 -> 20% of /api requests return 500. DELAY_MS=300 -> add latency.
  app.use('/api', async (req, res, next) => {
    if (config.delayMs > 0) await new Promise((r) => setTimeout(r, config.delayMs));
    if (config.failRate > 0 && Math.random() < config.failRate) {
      return res.status(500).json({ error: 'simulated failure (FAIL_RATE)' });
    }
    next();
  });

  // ---- Probes ----
  // Liveness: is the process alive? Never touches dependencies.
  app.get('/healthz', (req, res) => res.json({ status: 'ok' }));

  // Readiness: can this Pod serve traffic right now? Checks Postgres and Redis.
  // Each check is capped at 2 s, so the probe answers even when a dependency hangs.
  const withTimeout = (p) => Promise.race([
    p, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000).unref())]);
  app.get('/readyz', async (req, res) => {
    const checks = {};
    try { await withTimeout(db.query('SELECT 1')); checks.postgres = 'ok'; } catch (e) { checks.postgres = e.message; }
    try { await withTimeout(cache.ping()); checks.redis = 'ok'; } catch (e) { checks.redis = e.message; }
    const ready = checks.postgres === 'ok' && checks.redis === 'ok';
    res.status(ready ? 200 : 503).json({ ready, checks });
  });

  app.get('/metrics', async (req, res) => {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  });

  // ---- API ----
  // Version + colour make blue-green and canary visible in the browser.
  app.get('/api/version', (req, res) => {
    res.json({ version: config.version, color: config.color, pod: os.hostname() });
  });

  app.get('/api/visits', async (req, res, next) => {
    try { res.json({ visits: await cache.incr('visits') }); } catch (e) { next(e); }
  });

  app.get('/api/notes', async (req, res, next) => {
    try {
      const { rows } = await db.query('SELECT id, text, created_at FROM notes ORDER BY id DESC LIMIT 50');
      res.json(rows);
    } catch (e) { next(e); }
  });

  app.post('/api/notes', async (req, res, next) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 280) return res.status(400).json({ error: 'text must be 1-280 characters' });
    try {
      const { rows } = await db.query(
        'INSERT INTO notes (text) VALUES ($1) RETURNING id, text, created_at', [text]);
      res.status(201).json(rows[0]);
    } catch (e) { next(e); }
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(`[api] ${req.method} ${req.path}: ${err.message}`);
    res.status(500).json({ error: 'internal error' });
  });

  return app;
}

module.exports = { createApp };
