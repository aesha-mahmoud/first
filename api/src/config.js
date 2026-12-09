// All settings come from environment variables (-> ConfigMap / Secret in Kubernetes).
function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT || 8080),
    version: env.APP_VERSION || 'dev',
    color: env.APP_COLOR || 'blue',
    failRate: Number(env.FAIL_RATE || 0),
    delayMs: Number(env.DELAY_MS || 0),
    databaseUrl: env.DATABASE_URL || 'postgresql://notes:notes@localhost:5432/notes',
    redisUrl: env.REDIS_URL || 'redis://localhost:6379',
  };
}

module.exports = { loadConfig };
