'use strict';
const path = require('node:path');
const fs = require('node:fs');

// Tüm eski anahtarlar ve rütbe geçmişleri aynı biçimde kalır.
async function openStore(env = process.env) {
  const dir = path.resolve(env.DATA_DIR || path.join(__dirname, '..'));
  const file = path.join(dir, 'data.json');
  function read() {
    if (!fs.existsSync(file)) return {};
    const obj = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '') || '{}');
    if (!obj || Array.isArray(obj) || typeof obj !== 'object') throw Error('data.json biçimi geçersiz');
    return obj;
  }
  if (!env.DATABASE_URL) {
    fs.mkdirSync(dir, { recursive: true });
    const data = read();
    return {
      data,
      kind: env.RENDER && !env.DATA_DIR ? 'Geçici dosya' : 'Dosya',
      save() {
        fs.writeFileSync(file + '.tmp', JSON.stringify(data), { mode: 0o600 });
        fs.renameSync(file + '.tmp', file);
        return Promise.resolve();
      },
      async flush() {},
      async end() {},
    };
  }

  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: 2,
    connectionTimeoutMillis: 10000,
    statement_timeout: 15000,
  });
  pool.on('error', (err) => console.error('Veritabanı bağlantısı', err.code));
  await pool.query(
    'CREATE TABLE IF NOT EXISTS baratheon_v2 (guild text primary key, state jsonb not null, revision bigint not null default 0)',
  );
  const key = env.GUILD_ID.trim();
  const lookup = () => pool.query('SELECT state,revision FROM baratheon_v2 WHERE guild=$1', [key]);
  let result = await lookup();
  if (!result.rowCount) {
    await pool.query('INSERT INTO baratheon_v2(guild,state) VALUES ($1,$2) ON CONFLICT DO NOTHING', [
      key,
      JSON.stringify(read()),
    ]);
    result = await lookup();
  }
  const data = result.rows[0].state;
  let revision = result.rows[0].revision;
  let pending = Promise.resolve();
  let failure;
  return {
    data,
    kind: 'PostgreSQL',
    save() {
      const snapshot = JSON.stringify(data);
      const job = pending.then(async () => {
        const change = await pool.query(
          'UPDATE baratheon_v2 SET state=$1, revision=revision+1 WHERE guild=$2 AND revision=$3 RETURNING revision',
          [snapshot, key, revision],
        );
        if (!change.rowCount)
          throw Error('Veri başka bir süreçte değişti. Tek örnek çalıştırıp yeniden başlat.');
        revision = change.rows[0].revision;
        failure = null;
      });
      pending = job.catch((err) => {
        failure = err;
        console.error('Veritabanına yazılamadı', err.code || err.message);
      });
      return job;
    },
    async flush() {
      await pending;
      if (failure) throw failure;
    },
    async end() {
      await pending;
      await pool.end();
    },
  };
}
module.exports = { openStore };
