'use strict';
const express = require('express');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { randomBytes, createHash, timingSafeEqual } = require('node:crypto');
const { ChannelType: T } = require('discord.js');
const path = require('node:path');
const { check, validate, id } = require('./settings');
const digest = (v) => createHash('sha256').update(v).digest();
const now = () => Date.now();
function createApp(
  { client, guildId, settings, music, tickets, storage, changed, management, ranks, access },
  env = process.env,
) {
  const app = express();
  const sessions = new Map();
  const db = storage.data;
  const secure = !!env.RENDER || env.NODE_ENV === 'production';
  const cookieName = secure ? '__Host-barath' : 'barath';
  const opts = { secure, httpOnly: true, sameSite: 'strict', path: '/' };
  const cookie = (req) =>
    req.headers.cookie
      ?.split(/;\s*/)
      .find((c) => c.startsWith(cookieName + '='))
      ?.slice(cookieName.length + 1);
  if (env.RENDER) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          frameAncestors: ["'none'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: secure ? [] : null,
        },
      },
    }),
  );
  app.get('/health', (req, res) =>
    res.json({ ok: true, ready: client.isReady() && client.guilds.cache.has(guildId) }),
  );
  app.use(express.static(path.resolve(__dirname, '../public'), { maxAge: 0 }));
  app.use(
    '/api',
    (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      if (
        req.method !== 'GET' &&
        (req.get('X-Baratheon') !== 'panel' ||
          !req.is('application/json') ||
          (req.get('origin') && URL.parse(req.get('origin'))?.host !== req.get('host')))
      )
        return res.status(403).json({ error: 'İstek doğrulanamadı.' });
      next();
    },
    express.json({ limit: '32kb' }),
  );
  app.post(
    '/api/login',
    rateLimit({
      windowMs: 10 * 60000,
      limit: 8,
      skipSuccessfulRequests: true,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Çok sayıda deneme. 10 dakika sonra tekrar dene.' },
    }),
    (req, res) => {
      const input = req.body?.password;
      const owner = access?.consume(input);
      const validPassword =
        typeof input === 'string' &&
        env.PANEL_PASSWORD?.length >= 16 &&
        timingSafeEqual(digest(input), digest(env.PANEL_PASSWORD));
      if (!owner && !validPassword)
        return res
          .status(401)
          .json({ error: 'Giriş bilgisi geçersiz. Discord’da /panel ile yeni bir kod al.' });
      for (const [sid, expiry] of sessions) if (expiry <= now()) sessions.delete(sid);
      if (sessions.size >= 12) sessions.delete(sessions.keys().next().value);
      const token = randomBytes(32).toString('hex');
      const ttl = 8 * 3600000;
      sessions.set(token, now() + ttl);
      res.cookie(cookieName, token, { ...opts, maxAge: ttl }).json({ ok: true });
    },
  );
  app.use('/api', (req, res, next) => {
    const token = cookie(req);
    if (!token || !(sessions.get(token) > now()))
      return res.status(401).json({ error: 'Oturum açmalısın.' });
    next();
  });
  app.post('/api/logout', (req, res) => {
    sessions.delete(cookie(req));
    res.clearCookie(cookieName, opts).json({ ok: true });
  });
  app.use(
    '/api',
    rateLimit({ windowMs: 60000, limit: 100, message: { error: 'Biraz bekleyip tekrar dene.' } }),
    (req, res, next) => {
      const guild = client.guilds.cache.get(guildId);
      if (!client.isReady() || !guild?.available)
        return res.status(503).json({
          error: 'Discord bağlantısı bekleniyor. GUILD_ID ve botun sunucuda olduğunu kontrol et.',
        });
      req.guild = guild;
      next();
    },
  );
  app.get('/api/backup', (req, res) => {
    res.attachment('data.json').json(db);
  });
  app.get('/api/state', (req, res) => {
    const g = req.guild;
    const sorted = (rows) =>
      [...rows].sort((a, b) => a.position - b.position).map((c) => ({ id: c.id, name: c.name }));
    const channels = (type) => sorted(g.channels.cache.filter((c) => c.type === type).values());
    const members = Object.entries(db)
      .filter(([key, d]) => key.startsWith(g.id + '_') && Number.isFinite(d?.ticks))
      .map(([key, d]) => {
        const uid = key.slice(g.id.length + 1);
        return {
          id: uid,
          name: g.members.cache.get(uid)?.displayName || uid,
          ticks: d.ticks,
          rank: d.rank,
        };
      })
      .sort((a, b) => b.ticks - a.ticks);
    const m = db._meetings?.[g.id];
    res.json({
      guild: {
        id: g.id,
        name: g.name,
        count: g.memberCount,
        bot: client.user.username,
        ping: client.ws.ping,
        uptime: client.uptime,
        storage: storage.kind,
        inVoice: g.voiceStates.cache.filter((s) => s.channelId && !s.member?.user.bot).size,
      },
      options: {
        roles: sorted(g.roles.cache.filter((r) => r.id !== g.id && !r.managed).values()),
        text: channels(T.GuildText),
        voice: channels(T.GuildVoice),
        category: channels(T.GuildCategory),
        ranks,
      },
      settings,
      music: music.state(),
      tickets: tickets.live(),
      closed: tickets.history.slice(0, 20),
      meeting: m
        ? { start: m.start, voiceId: m.voiceId, total: m.roster?.length, seen: m.seen.length }
        : null,
      members: members.slice(0, 100),
      memberTotal: members.length,
      activity: (db._activity || []).slice(0, 25),
    });
  });
  app.get('/api/tickets/:id/messages', async (req, res) => {
    const key = req.params.id;
    check(id.safeParse(key).success && tickets.opened[key], 'Açık ticket bulunamadı.');
    const channel = req.guild.channels.cache.get(key);
    check(channel, 'Kanal bulunamadı.');
    const logs = await channel.messages.fetch({ limit: 40 });
    res.json({
      messages: [...logs.values()].reverse().map((m) => ({
        name: m.author.username,
        text: [
          m.cleanContent || m.content,
          ...m.embeds.map((e) => e.description),
          ...m.attachments.map((a) => 'Dosya · ' + a.name),
        ]
          .filter(Boolean)
          .join('\n'),
        time: m.createdTimestamp,
      })),
    });
  });
  app.post('/api/settings/:section', async (req, res) => {
    const key = req.params.section;
    const previous = settings[key];
    const value = validate(req.guild, key, req.body, previous);
    settings[key] = value;
    changed(key, previous);
    await storage.save();
    res.json({ message: 'Ayarlar kaydedildi.' });
  });
  app.post('/api/music/:action', async (req, res) => {
    check(req.params.action !== 'search', 'Bu işlem Discord’daki /ara komutuyla kullanılabilir.');
    const message = await music.control(req.guild, req.params.action, req.body);
    res.json({ message });
  });
  app.post('/api/tickets/:action', async (req, res) => {
    const { action } = req.params;
    if (action === 'publish') return res.json({ message: await tickets.publish(req.guild) });
    check(id.safeParse(req.body.id).success, 'Geçerli bir talep seç.');
    res.json({ message: await tickets.manage(req.guild, req.body.id, action, null, req.body) });
  });
  app.post('/api/manage/:action', async (req, res) => {
    const message = await management(req.guild, req.params.action, req.body);
    await storage.flush();
    res.json({ message });
  });
  app.use((err, req, res, next) => {
    if (!err.public) console.warn('Panel işlemi başarısız', err.code || err.name);
    const msg = err.public
      ? err.message
      : err.type?.startsWith('entity.')
        ? 'İstek biçimi geçersiz.'
        : [50013, 50001].includes(err.code)
          ? 'Discord erişimi eksik. Botun izinlerini ve rol sırasını kontrol et.'
          : 'İşlem tamamlanamadı. Render kayıtlarını kontrol et.';
    res.status(err.public ? 400 : err.type?.startsWith('entity.') ? 400 : 500).json({ error: msg });
  });
  return app;
}
module.exports = { createApp };
