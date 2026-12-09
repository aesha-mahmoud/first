// CLI: `node src/migrate.js` -> creates the schema, then exits 0 (or 1 on failure).
const { loadConfig } = require('./config');
const { createPool, migrate } = require('./db');

(async () => {
  const pool = createPool(loadConfig().databaseUrl);
  try {
    await migrate(pool);
    console.log('[migrate] schema is up to date');
    process.exitCode = 0;
  } catch (e) {
    console.error('[migrate] failed:', e.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
