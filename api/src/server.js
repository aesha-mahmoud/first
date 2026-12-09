const { createClient } = require('redis');
const { loadConfig } = require('./config');
const { createPool } = require('./db');
const { createApp } = require('./app');

const config = loadConfig();
const pool = createPool(config.databaseUrl);
// disableOfflineQueue: fail fast while Redis is down instead of hanging requests and probes
const redis = createClient({ url: config.redisUrl, disableOfflineQueue: true });
redis.on('error', (e) => console.error('[redis]', e.message));
redis.connect().catch(() => {}); // readiness probe reports the problem; the client keeps retrying

const cache = { ping: () => redis.ping(), incr: (key) => redis.incr(key) };
const app = createApp({ db: pool, cache, config });

const server = app.listen(config.port, () => {
  console.log(`[api] notes-api ${config.version} (${config.color}) listening on :${config.port}`);
});

// Graceful shutdown: Kubernetes sends SIGTERM, then waits terminationGracePeriodSeconds.
function shutdown(signal) {
  console.log(`[api] ${signal} received, draining connections`);
  server.close(async () => {
    await Promise.allSettled([pool.end(), redis.quit()]);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
