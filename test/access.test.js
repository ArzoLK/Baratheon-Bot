'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { MessageFlags } = require('discord.js');
const { panelAccess } = require('../lib/panel-access');
const { createApp } = require('../lib/web');
const { resolveGuild } = require('../index');
const guildId = '123456789012345670';
const serverOwner = '123456789012345671';
const botOwner = '123456789012345672';
function requestCode(access, userId) {
  return access.issue({
    guild: { id: guildId, ownerId: serverOwner },
    user: { id: userId },
    client: { application: { owner: null, fetch: async () => ({ owner: { id: botOwner } }) } },
    deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
    editReply: async (reply) => reply.content?.match(/[A-F0-9]{16}/)?.[0],
  });
}
test('Sunucu açıkça seçilir veya yalnızca tek sunucu varsa bulunur', async () => {
  assert.equal(await resolveGuild(guildId), guildId);
  assert.equal(await resolveGuild('', { get: async () => [{ id: guildId }] }), guildId);
  await assert.rejects(resolveGuild('', { get: async () => [{ id: guildId }, { id: botOwner }] }));
});
test('Panel kodu sadece sahiplere verilir, yenilemede ve 5 dakika sonra iptal olur', async () => {
  let time = 1000;
  const access = panelAccess(guildId, {}, () => time);
  assert.equal(await requestCode(access, 'outsider'), undefined);
  const first = await requestCode(access, serverOwner);
  assert.ok(first);
  const next = await requestCode(access, serverOwner);
  assert.equal(access.consume(first), null);
  assert.equal(access.consume(next), serverOwner);
  assert.equal(access.consume(next), null);
  assert.equal(access.consume(await requestCode(access, botOwner)), botOwner);
  const expired = await requestCode(access, serverOwner);
  time += 300000;
  assert.equal(access.consume(expired), null);
});
test('Render üzerinde PANEL_PASSWORD olmadan tek kullanımlık kodla oturum açılır', async (t) => {
  const access = panelAccess(guildId, { RENDER_EXTERNAL_URL: 'https://example.onrender.com' });
  const app = createApp({ access, guildId, storage: { data: {} } }, { RENDER: 'true' });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const login = (password) =>
    fetch('http://127.0.0.1:' + server.address().port + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Baratheon': 'panel' },
      body: JSON.stringify({ password }),
    });
  assert.equal((await login('')).status, 401);
  const code = await requestCode(access, serverOwner);
  const result = await login(code);
  assert.equal(result.status, 200);
  assert.match(result.headers.get('set-cookie'), /Secure/);
  assert.equal((await login(code)).status, 401);
});
