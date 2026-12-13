'use strict';
// Yalnızca daha önce başlatılmamış bir sunucu kaydına aktarır.
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
async function run() {
  const id = process.env.GUILD_ID?.trim();
  if (!/^\d{17,20}$/.test(id || '') || !process.env.DATABASE_URL)
    throw Error('GUILD_ID ve DATABASE_URL gerekli.');
  const file = path.join(process.env.DATA_DIR || __dirname, 'data.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  if (!data || Array.isArray(data) || typeof data !== 'object' || !Object.keys(data).length)
    throw Error('Boş veya geçersiz yedek.');
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 12000 });
  await db.connect();
  try {
    await db.query(
      'CREATE TABLE IF NOT EXISTS baratheon_v2 (guild text primary key, state jsonb not null, revision bigint not null default 0)',
    );
    const result = await db.query(
      'INSERT INTO baratheon_v2(guild,state) VALUES ($1,$2) ON CONFLICT DO NOTHING',
      [id, JSON.stringify(data)],
    );
    console.log(
      result.rowCount ? 'Yedek aktarıldı.' : 'Sunucu kaydı zaten var. Hiçbir veri değiştirilmedi.',
    );
  } finally {
    await db.end();
  }
}
run().catch((err) => {
  console.error('Aktarım tamamlanamadı.', err.code || err.name);
  process.exitCode = 1;
});
