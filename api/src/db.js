const { Pool } = require('pg');

function createPool(databaseUrl) {
  return new Pool({ connectionString: databaseUrl, max: 5, connectionTimeoutMillis: 3000 });
}

// Idempotent schema setup. Run it as a Kubernetes Job (or an Argo CD PreSync hook), not at app start.
async function migrate(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notes (
      id         SERIAL PRIMARY KEY,
      text       VARCHAR(280) NOT NULL,
      created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
    )`);
}

module.exports = { createPool, migrate };
