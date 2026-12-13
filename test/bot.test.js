'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { EventEmitter, once } = require('node:events');
const { Readable, PassThrough } = require('node:stream');
const { spawnSync } = require('node:child_process');
const { Collection, ChannelType: T, PermissionFlagsBits: P } = require('discord.js');
const { configure, validate } = require('../lib/settings');
const { Music, source, commands: mc, decode } = require('../lib/music');
const { Tickets, commands: tc, card } = require('../lib/tickets');
const { createApp } = require('../lib/web');
const { openStore } = require('../lib/store');
const voice = require('@discordjs/voice');
const sid = '123456789012345670',
  role = '123456789012345671',
  uid = '123456789012345672';
const room = '123456789012345673',
  support = '123456789012345674',
  logId = '123456789012345675';
function fake() {
  const s = configure({
    general: { guardRoles: [], staff: [], log: '' },
    social: { channel: '', tiktok: [], youtube: '' },
  });
  const guild = {
    available: true,
    id: sid,
    name: 'Test',
    memberCount: 2,
    channels: { cache: new Collection() },
    roles: { cache: new Collection([[role, { id: role, name: 'Destek' }]]) },
    members: { me: { id: '123456789012345678' }, cache: new Collection() },
    voiceStates: { cache: new Collection() },
  };
  const member = {
    id: uid,
    displayName: 'Üye',
    permissions: { has: () => false },
    roles: { cache: new Collection() },
  };
  const ch = {
    id: room,
    name: 'Müzik',
    guild,
    type: T.GuildVoice,
    permissionsFor: () => ({ has: () => true }),
  };
  guild.channels.cache.set(room, ch);
  member.voice = { channelId: room, channel: ch };
  const db = {};
  const items = [];
  guild.channels.create = async (opts) => {
    items.push(opts);
    const c = {
      id: support,
      guild,
      type: T.GuildText,
      name: opts.name,
      send: async (data) => items.push(data),
      delete: async () => items.push('deleted'),
      permissionsFor: () => ({ has: () => true }),
      messages: { fetch: async () => new Collection() },
    };
    guild.channels.cache.set(c.id, c);
    return c;
  };
  const ticket = new Tickets({
    db,
    settings: s,
    activity: () => {},
    staff: () => false,
    save: async () => {},
    mark: () => {},
  });
  return { s, guild, member, db, items, ticket };
}
test('Komutlar, düğmeler ve ses bağımlılıkları yüklenir', () => {
  const cmds = [...tc, ...mc].map((c) => c.toJSON());
  assert.equal(new Set(cmds.map((c) => c.name)).size, 12);
  assert.equal(card(fake().s.tickets).components[0].toJSON().components.length, 3);
  assert.ok(require('@snazzah/davey'));
  const resource = voice.createAudioResource(new PassThrough(), {
    inputType: voice.StreamType.Raw,
    inlineVolume: true,
  });
  assert.equal(resource.volume.volume, 1);
  resource.playStream.destroy();
});
test('Kaynaklar sabit alan adlarıyla sınırlıdır', () => {
  const c = fake().s.music;
  assert.equal(source('Müzik ara', c).input, 'ytsearch1:Müzik ara');
  assert.equal(
    source('https://youtu.be/abcdefghijk?t=1', c).input,
    'https://www.youtube.com/watch?v=abcdefghijk',
  );
  assert.equal(source('https://cdn.discordapp.com/attachments/12/45/test.mp3?ex=42', c).kind, 'file');
  for (const q of [
    'https://example.org/file',
    'http://127.0.0.1/audio',
    'file:///abc',
    'https://youtube.com.attacker.net/watch?v=abcdefghijk',
    'https://cdn.discordapp.com/file.mp3',
  ])
    assert.throws(() => source(q, c));
  assert.equal(source('deneme', { ...c, youtube: false }).input, 'scsearch1:deneme');
  assert.throws(() => source('deneme', { ...c, youtube: false, soundcloud: false }));
});
test('Sunucu dışı kanal, @everyone, bilinmeyen anahtar ve hatalı sınır reddedilir', () => {
  const { guild, s } = fake();
  const valid = { ...s.music, voice: room };
  assert.deepEqual(validate(guild, 'music', valid), valid);
  for (const extra of [{ text: room }, { volume: 500 }, { dj: sid }, { maxQueue: 0 }, { admin: true }])
    assert.throws(() => validate(guild, 'music', { ...valid, ...extra }));
  assert.throws(() => validate(guild, 'tickets', { ...s.tickets, ping: true }));
  assert.throws(() => validate(guild, '__proto__', {}));
});
test('Varsayılan ticket rol seçmeden açılır ve üyeye özel kalır', async () => {
  const { ticket, guild, member, items } = fake();
  await ticket.create(guild, member, 0);
  const overwrites = items[0].permissionOverwrites;
  assert.equal(overwrites.length, 3);
  assert.deepEqual(overwrites[0], { type: 0, id: guild.id, deny: [P.ViewChannel] });
  assert.equal(overwrites[2].id, member.id);
  await assert.rejects(ticket.manage(guild, support, 'claim', member));
});
test('Ticket özel açılır, çift açma ve yetkisiz kapatma engellenir', async () => {
  const { ticket, s, guild, member, items } = fake();
  Object.assign(s.tickets, { enabled: true, support: role });
  const results = await Promise.allSettled([
    ticket.create(guild, member, 0),
    ticket.create(guild, member, 0),
  ]);
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
  assert.deepEqual(items[0].permissionOverwrites[0].deny, [P.ViewChannel]);
  assert.deepEqual(
    items[0].permissionOverwrites.map((o) => o.id),
    [sid, guild.members.me.id, uid, role],
  );
  await assert.rejects(ticket.create(guild, member, 1));
  await assert.rejects(ticket.manage(guild, support, 'claim', member));
  await assert.rejects(ticket.manage(guild, support, 'close', { ...member, id: role }));
  await ticket.manage(guild, support, 'claim', null);
  await ticket.manage(guild, support, 'reply', null, { text: '@everyone' });
  assert.deepEqual(items.at(-1).allowedMentions, { parse: [] });
  s.tickets.ownerClose = false;
  await assert.rejects(ticket.manage(guild, support, 'close', member));
  await ticket.manage(guild, support, 'close', null);
  assert.equal(ticket.live().length, 0);
  assert.equal(ticket.history.length, 1);
});
test('Döküm hatasında veya herkese açık kayıtta ticket silinmez', async () => {
  const { ticket, s, guild, member, items } = fake();
  Object.assign(s.tickets, { enabled: true, support: role, transcript: true, log: logId });
  await ticket.create(guild, member, 0);
  const log = {
    type: T.GuildText,
    id: logId,
    permissionsFor: () => ({ has: () => true }),
    send: async () => {},
  };
  guild.channels.cache.set(logId, log);
  await assert.rejects(ticket.manage(guild, support, 'close', member));
  log.permissionsFor = () => ({ has: () => false });
  log.send = async () => {
    throw Error('Gönderilemedi');
  };
  await assert.rejects(ticket.manage(guild, support, 'close', member));
  assert.equal(ticket.live().length, 1);
  assert.ok(!items.includes('deleted'));
  let file;
  log.send = async (body) => {
    file = body.files[0];
  };
  await ticket.manage(guild, support, 'close', member);
  assert.ok(file.attachment.length);
  assert.equal(items.at(-1), 'deleted');
});
function voiceMock() {
  return {
    ...voice,
    entersState: async () => {},
    joinVoiceChannel() {
      return Object.assign(new EventEmitter(), {
        subscribe() {},
        state: { status: 'ready' },
        destroy() {
          this.state.status = 'destroyed';
        },
      });
    },
    createAudioPlayer() {
      return Object.assign(new EventEmitter(), {
        state: { status: 'idle' },
        play() {
          this.state.status = 'playing';
        },
        stop() {
          this.state.status = 'idle';
        },
        pause() {
          this.state.status = 'paused';
          return true;
        },
        unpause() {
          this.state.status = 'playing';
          return true;
        },
      });
    },
    createAudioResource() {
      return {
        volume: {
          setVolume(n) {
            this.n = n;
          },
        },
      };
    },
  };
}
test('Başarısız kaynaktan sonra gelen gecikmiş hata ve bitiş olayları sonraki parçayı atlamaz', async () => {
  const { s, guild, member } = fake();
  const failures = [];
  const music = new Music(
    s,
    () => false,
    () => {},
    voiceMock(),
    (_track, fail) => {
      failures.push(fail);
      return { stop() {}, stream: new PassThrough() };
    },
  );
  for (const query of ['A', 'B', 'C']) music.control(guild, 'add', { query }, member);
  await new Promise((resolve) => setImmediate(resolve));
  const old = music.resource;
  failures[0]('İlk parça açılamadı');
  await new Promise((resolve) => setImmediate(resolve));
  failures[0]('Gecikmiş hata');
  music.player.emit('error', { resource: old });
  music.player.emit('idle', { resource: old });
  assert.equal(music.state().current.title, 'B');
  assert.deepEqual(
    music.state().queue.map((t) => t.title),
    ['C'],
  );
  music.stop();
});
test('Müzik sırası, ses, DJ, tekrar, geçiş ve kapanış', async () => {
  const { s, guild, member } = fake();
  const api = voiceMock();
  const m = new Music(
    s,
    () => false,
    () => {},
    api,
    () => ({ stop() {}, stream: new PassThrough() }),
  );
  s.music.dj = role;
  s.music.maxQueue = 3;
  for (const query of ['A', 'B', 'C']) m.control(guild, 'add', { query }, member);
  assert.throws(() => m.control(guild, 'add', { query: 'D' }, member));
  assert.throws(() => m.control(guild, 'pause', {}, member));
  await new Promise((resolve) => setImmediate(resolve));
  m.control(guild, 'volume', { volume: 45 });
  assert.equal(m.resource.volume.n, 0.45);
  m.control(guild, 'up', { id: m.queue[1].id });
  m.control(guild, 'repeat', { repeat: 'all' });
  m.player.emit('idle', { resource: m.resource });
  assert.equal(m.current.title, 'C');
  assert.equal(m.queue.at(-1).title, 'A');
  m.control(guild, 'skip', {});
  assert.equal(m.current.title, 'B');
  m.control(guild, 'stop', {});
  assert.equal(m.current, null);
  assert.equal(m.queue.length, 0);
});
test('Eski data.json korunur ve bozuk kayıt ezilmez', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brth-'));
  const file = path.join(dir, 'data.json');
  t.after(() => {
    fs.unlinkSync(file);
    fs.rmdirSync(dir);
  });
  fs.writeFileSync(file, JSON.stringify({ [sid + '_' + uid]: { ticks: 37 } }));
  const store = await openStore({ DATA_DIR: dir });
  store.data._settings = fake().s;
  await store.save();
  const next = await openStore({ DATA_DIR: dir });
  assert.equal(next.data[sid + '_' + uid].ticks, 37);
  assert.equal(next.data._settings.music.volume, 65);
  fs.writeFileSync(file, '{');
  await assert.rejects(openStore({ DATA_DIR: dir }));
  assert.equal(fs.readFileSync(file, 'utf8'), '{');
});
test('Panel giriş, oturum, kaynak kontrolü, kayıt ve çıkış', async (t) => {
  const { guild, s, db, ticket } = fake();
  const password = 'yerel-deneme-parolasi';
  const ctx = {
    client: {
      isReady: () => true,
      guilds: { cache: new Map([[sid, guild]]) },
      ws: { ping: 4 },
      user: { username: 'test' },
      uptime: 100,
    },
    guildId: sid,
    settings: s,
    tickets: ticket,
    music: { state: () => ({}) },
    storage: { data: db, save: async () => {} },
    changed: () => {},
    ranks: [],
  };
  const app = createApp(ctx, { PANEL_PASSWORD: password });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const root = 'http://127.0.0.1:' + server.address().port;
  let cookie = '';
  const request = (route, body, origin = root) =>
    fetch(root + route, {
      method: body ? 'POST' : 'GET',
      headers: { cookie, origin, 'Content-Type': 'application/json', 'X-Baratheon': 'panel' },
      body: JSON.stringify(body),
    });
  assert.equal((await request('/')).status, 200);
  assert.equal((await request('/api/state')).status, 401);
  assert.equal((await request('/api/backup')).status, 401);
  assert.equal((await request('/api/login', { password: 'yanlış' })).status, 401);
  const login = await request('/api/login', { password });
  const header = login.headers.get('set-cookie');
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Strict/);
  cookie = header.split(';')[0];
  const state = await request('/api/state');
  const backup = await request('/api/backup');
  assert.match(backup.headers.get('content-disposition'), /data.json/);
  assert.equal((await backup.text()).includes(password), false);
  assert.equal(state.status, 200);
  assert.equal((await state.text()).includes(password), false);
  assert.equal((await request('/api/settings/music', s.music, 'https://example.com')).status, 403);
  assert.equal((await request('/api/settings/music', { ...s.music, volume: 200 })).status, 400);
  assert.equal((await request('/api/settings/music', { ...s.music, volume: 44 })).status, 200);
  assert.equal(s.music.volume, 44);
  await request('/api/logout', {});
  assert.equal((await request('/api/state')).status, 401);
});
test(
  'FFmpeg → 48 kHz stereo → Opus',
  {
    skip:
      spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-version'], { windowsHide: true }).status !== 0,
  },
  async (t) => {
    const ff = process.env.FFMPEG_PATH || 'ffmpeg';
    const wav = spawnSync(
      ff,
      ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5', '-f', 'wav', 'pipe:1'],
      { windowsHide: true },
    );
    assert.equal(wav.status, 0);
    t.mock.method(globalThis, 'fetch', async () => new Response(wav.stdout));
    const errors = [];
    const audio = decode({ kind: 'file', input: 'fixture' }, (m) => errors.push(m));
    t.after(audio.stop);
    const pcm = [];
    for await (const chunk of audio.stream) pcm.push(chunk);
    const bytes = Buffer.concat(pcm);
    assert.equal(bytes.length, 96000);
    const resource = voice.createAudioResource(Readable.from([bytes], { objectMode: false }), {
      inputType: voice.StreamType.Raw,
      inlineVolume: true,
    });
    const packets = [];
    for await (const packet of resource.playStream) packets.push(packet);
    assert.ok(packets.length > 0);
    assert.deepEqual(errors, []);
  },
);
