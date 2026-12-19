const {
  Client,
  Events,
  GatewayIntentBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  escapeMarkdown,
  EmbedBuilder,
  SlashCommandBuilder,
  REST,
  Routes,
  PermissionFlagsBits,
  MessageFlags,
  AuditLogEvent,
  ChannelType,
} = require('discord.js');

const { openStore } = require('./lib/store');
const { configure, check, id } = require('./lib/settings');
const { Tickets, commands: ticketCommands } = require('./lib/tickets');
const { Music, commands: musicCommands } = require('./lib/music');
const { createApp } = require('./lib/web');
const { panelAccess } = require('./lib/panel-access');
const TOKEN = process.env.TOKEN?.trim();
const list = (s = '') =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
async function resolveGuild(configured, rest) {
  if (configured?.trim()) {
    if (!id.safeParse(configured.trim()).success) throw Error('GUILD_ID geçersiz.');
    return configured.trim();
  }
  const guilds = await rest.get(Routes.userGuilds(), { query: new URLSearchParams({ limit: '2' }) });
  if (guilds.length !== 1) throw Error('Tek bir sunucu bulunamadı. Render’da GUILD_ID belirt.');
  return id.parse(guilds[0].id);
}
async function main() {
  if (!TOKEN) throw Error('TOKEN gerekli.');
  const GUILD_ID = await resolveGuild(process.env.GUILD_ID, new REST({ version: '10' }).setToken(TOKEN));
  const access = panelAccess(GUILD_ID);
  const storage = await openStore({ ...process.env, GUILD_ID });
  const db = storage.data;
  const settings = (db._settings = configure(
    {
      general: {
        log: process.env.LOG_CHANNEL_ID || '',
        staff: list(process.env.STAFF_ROLE_IDS),
        guardRoles: list(
          process.env.CHANNEL_GUARD_ROLE_IDS ||
            '1459160939340370082,1459160941282197617,1565979478180761692,1526662678427336826',
        ),
      },
      social: {
        channel: process.env.NOTIFICATION_CHANNEL_ID || '1573486120866685111',
        youtube: 'ArzoLX',
        tiktok: ['baratheonmc_', 'shahemsettin', 'arzolkk'],
      },
    },
    db._settings,
  ));
  const activity = (kind, text) => {
    db._activity ||= [];
    db._activity.unshift({ kind, text, time: Date.now() });
    db._activity.splice(60);
  };
  function saveDB() {
    return storage.save();
  }
  process.on('unhandledRejection', (err) => console.error('Beklenmeyen hata', err?.code || err?.name));

  // RÜTBE VE TİK SİSTEMİ
  const RANKS = [
    { name: 'Member Of Baratheon', threshold: 0 },
    { name: 'Co-Muhafız', threshold: 5 },
    { name: 'Muhafız', threshold: 10 },
    { name: 'Man-at-Arms', threshold: 15 },
    { name: 'Squire', threshold: 20 },
    { name: 'Ser', threshold: 25 },
    { name: 'Lord', threshold: 30 },
    { name: 'Heir', threshold: 35 },
    { name: 'Guardian', threshold: 40 },
    { name: 'KingsGuard', threshold: 45 },
    { name: 'Dük', threshold: 50 },
    { name: 'Baron', threshold: 55 },
    { name: 'Mayor', threshold: null },
    { name: 'Councial', threshold: null },
  ];

  const RANK_NAMES = RANKS.map((r) => r.name);

  if (!db._notifications || typeof db._notifications !== 'object') {
    db._notifications = {
      initialized: false,
      youtubeChannelId: '',
      youtubeVideoIds: [],
      tiktokVideoIds: {},
    };
  }

  if (!Array.isArray(db._notifications.youtubeVideoIds)) {
    db._notifications.youtubeVideoIds = [];
  }

  if (!db._notifications.tiktokVideoIds || typeof db._notifications.tiktokVideoIds !== 'object') {
    db._notifications.tiktokVideoIds = {};
  }

  function getData(guildId, userId) {
    const key = `${guildId}_${userId}`;

    if (!db[key]) {
      db[key] = {
        ticks: 0,
        rank: RANKS[0].name,
        history: [],
        manualRank: false,
      };
    }

    return db[key];
  }

  function eligibleRank(ticks) {
    const matched = RANKS.filter((r) => r.threshold !== null && ticks >= r.threshold);

    return matched.length ? matched.at(-1).name : RANKS[0].name;
  }

  function isStaff(member) {
    return Boolean(
      member &&
      (member.permissions.has(PermissionFlagsBits.Administrator) ||
        member.roles.cache.some((role) => settings.general.staff.includes(role.id))),
    );
  }

  // KANAL KORUMA YARDIMCILARI
  const recentGuardActions = new Set();

  function markGuardAction(key, ttlMs = 6000) {
    recentGuardActions.add(key);
    setTimeout(() => recentGuardActions.delete(key), ttlMs);
  }

  function hasChannelGuardRole(member) {
    if (!member) return false;
    if (member.id === member.guild.ownerId) return true;
    return member.roles.cache.some((role) => settings.general.guardRoles.includes(role.id));
  }

  function serializeOverwrites(channel) {
    if (!channel.permissionOverwrites?.cache) return [];

    return channel.permissionOverwrites.cache.map((ow) => ({
      id: ow.id,
      type: ow.type,
      allow: ow.allow.bitfield.toString(),
      deny: ow.deny.bitfield.toString(),
    }));
  }

  async function resolveActor(guild, auditType, targetId) {
    try {
      const logs = await guild.fetchAuditLogs({
        type: auditType,
        limit: 5,
      });

      const now = Date.now();
      const entry = logs.entries.find((e) => {
        const sameTarget = !targetId || e.target?.id === targetId;
        const recent = now - e.createdTimestamp < 10000;
        return sameTarget && recent && e.executor;
      });

      if (!entry?.executor) return null;

      const member = await guild.members.fetch(entry.executor.id).catch(() => null);
      return {
        user: entry.executor,
        member,
      };
    } catch (err) {
      console.error('Denetim kaydı okunamadı:', err.message);
      return null;
    }
  }

  async function kickUnauthorizedActor(guild, actorInfo, reason) {
    if (!settings.general.kick) return actorInfo?.user ? actorInfo.user.tag : 'Bilinmiyor';
    if (!actorInfo?.user || actorInfo.user.id === client.user.id) {
      return 'İşlemi yapan tespit edilemedi veya bot';
    }

    if (actorInfo.user.id === guild.ownerId) {
      return 'Sunucu sahibi kicklenemez';
    }

    const member = actorInfo.member || (await guild.members.fetch(actorInfo.user.id).catch(() => null));

    if (!member) {
      return `<@${actorInfo.user.id}> (Sunucuda bulunamadı)`;
    }

    if (!member.kickable) {
      return `<@${actorInfo.user.id}> (Kicklenemedi - rol sırası veya yetki yetersiz)`;
    }

    try {
      await member.kick(reason);
      return `<@${actorInfo.user.id}> (Kicklendi)`;
    } catch (err) {
      console.error('Yetkisiz kullanıcı kicklenemedi:', err.message);
      return `<@${actorInfo.user.id}> (Kick hatası)`;
    }
  }

  function record(data, action, reason, actor) {
    data.history.unshift({
      action,
      reason,
      actor: actor === 'panel' ? 'Yönetim paneli' : `<@${actor}>`,
      date: new Date().toISOString().slice(0, 10),
    });

    if (data.history.length > 100) {
      data.history.length = 100;
    }
  }

  // OTOMATİK ROL SİSTEMİ
  async function syncRank(member, rankName) {
    const guild = member.guild;

    const role = guild.roles.cache.find((r) => r.name === rankName);

    if (!role) {
      return `Sunucuda **${rankName}** rolü bulunamadı.`;
    }

    try {
      const toRemove = member.roles.cache.filter((r) => RANK_NAMES.includes(r.name) && r.id !== role.id);

      if (toRemove.size) {
        await member.roles.remove([...toRemove.values()], 'Baratheon rütbe güncellemesi');
      }

      if (!member.roles.cache.has(role.id)) {
        await member.roles.add(role, 'Baratheon rütbe güncellemesi');
      }

      return null;
    } catch (err) {
      console.error('Rol güncelleme hatası:', err);

      return 'Botun Rolleri Yönet izni veya yeterli rol sırası yok.';
    }
  }

  // BOT AÇILDIĞINDA TÜM KAYITLI ÜYELERİN RÜTBELERİNİ DÜZELT
  async function syncSavedMemberRanks(guild) {
    const prefix = `${guild.id}_`;

    const savedEntries = Object.entries(db).filter(
      ([key, value]) => key.startsWith(prefix) && value && typeof value.ticks === 'number',
    );

    if (!savedEntries.length) return;

    await guild.members.fetch().catch((err) => {
      console.error('Üyeler alınamadı:', err.message);
    });

    for (const [key, data] of savedEntries) {
      const userId = key.slice(prefix.length);
      const member = guild.members.cache.get(userId);

      if (!member) continue;

      if (!data.manualRank) {
        data.rank = eligibleRank(data.ticks);
      }

      const roleError = await syncRank(member, data.rank);

      if (roleError) {
        console.warn(`[Rütbe senkronizasyonu] ${member.user.tag}: ${roleError}`);
      }
    }

    saveDB();
  }

  async function sendLog(guild, title, fields) {
    if (!settings.general.log) return;

    try {
      const channel = await guild.channels.fetch(settings.general.log);

      if (!channel?.isTextBased()) return;

      const embed = new EmbedBuilder()
        .setTitle(title)
        .setColor(0xf1c40f)
        .addFields(
          fields.map((f) => ({
            name: f.name,
            value: String(f.value),
            inline: Boolean(f.inline),
          })),
        )
        .setTimestamp();

      await channel.send({
        embeds: [embed],
        allowedMentions: { parse: [] },
      });
    } catch (err) {
      console.error('Log gönderilemedi:', err.message);
    }
  }

  async function fetchTextWithTimeout(url, headers = {}, timeoutMs = 12000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
          ...headers,
        },
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  }

  function decodeXmlEntities(str = '') {
    return str
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }

  function extractYouTubeVideoId(urlStr = '') {
    try {
      const u = new URL(urlStr);

      if (u.hostname.includes('youtu.be')) {
        return u.pathname.replace(/^\/+/, '').split('/')[0] || '';
      }

      if (u.hostname.includes('youtube.com')) {
        if (u.searchParams.get('v')) {
          return u.searchParams.get('v');
        }

        const shortsMatch = u.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]+)/);

        if (shortsMatch?.[1]) return shortsMatch[1];
      }
    } catch {}

    return '';
  }

  function isValidHttpUrl(urlStr = '') {
    try {
      const u = new URL(urlStr);
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch {
      return false;
    }
  }

  async function resolveYouTubeChannelId(handle) {
    if (
      db._notifications.youtubeChannelId &&
      (!db._notifications.handle || db._notifications.handle === handle)
    ) {
      return db._notifications.youtubeChannelId;
    }

    const html = await fetchTextWithTimeout(`https://www.youtube.com/@${encodeURIComponent(handle)}`);

    const match =
      html.match(/"channelId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,})"/) ||
      html.match(/https:\/\/www\.youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,})/) ||
      html.match(/channel_id=(UC[a-zA-Z0-9_-]{20,})/);

    if (!match?.[1]) {
      throw new Error(`@${handle} kanal ID'si bulunamadı.`);
    }

    db._notifications.handle = handle;
    db._notifications.youtubeChannelId = match[1];
    saveDB();

    return match[1];
  }

  function parseYouTubeFeed(xml) {
    const entries = [];
    const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
    let match;

    while ((match = entryRegex.exec(xml)) !== null) {
      const block = match[1];

      const videoId = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1]?.trim();

      const titleRaw = block.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim() || 'Yeni YouTube Videosu';

      const authorRaw =
        block.match(/<name>([\s\S]*?)<\/name>/)?.[1]?.trim() || `@${settings.social.youtube}`;

      const published = block.match(/<published>([^<]+)<\/published>/)?.[1]?.trim() || '';

      if (videoId) {
        entries.push({
          id: videoId,
          title: decodeXmlEntities(titleRaw),
          author: decodeXmlEntities(authorRaw),
          published,
          url: `https://www.youtube.com/watch?v=${videoId}`,
          thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        });
      }
    }

    return entries;
  }

  function parseTikTokVideos(html, handle) {
    const foundIds = [];
    const literal = handle.replaceAll('.', '\\.');
    const seen = new Set();

    const patterns = [
      new RegExp(`https?://www\\.tiktok\\.com/@${literal}/video/(\\d+)`, 'gi'),
      new RegExp(`/@${literal}/video/(\\d+)`, 'gi'),
      /"aweme_id"\s*:\s*"(\d{10,})"/g,
      /"itemList"\s*:\s*\["(\d{10,})"/g,
    ];

    for (const regex of patterns) {
      let m;

      while ((m = regex.exec(html)) !== null) {
        const id = m[1];

        if (id && !seen.has(id)) {
          seen.add(id);
          foundIds.push(id);
        }
      }
    }

    return foundIds.slice(0, 5).map((id) => ({
      id,
      handle,
      url: `https://www.tiktok.com/@${handle}/video/${id}`,
    }));
  }

  async function getNotificationChannel() {
    if (!settings.social.channel) return null;

    const channel = await client.channels.fetch(settings.social.channel).catch(() => null);

    return channel?.guild?.id === GUILD_ID && channel.isTextBased() ? channel : null;
  }

  async function sendVideoNotification(channel, embed) {
    await channel.send({
      embeds: [embed],
      allowedMentions: { parse: [] },
    });
  }

  let isCheckingFeeds = false;

  async function checkSocialNotifications() {
    if (isCheckingFeeds || !settings.social.enabled || !settings.social.channel) return;

    isCheckingFeeds = true;

    try {
      const channel = await getNotificationChannel();

      if (!channel) {
        console.warn('Bildirim kanalı bulunamadı.');
        return;
      }

      const firstRun = !db._notifications.initialized;
      let stateChanged = false;

      let ytVideos = [];

      if (settings.social.youtube)
        try {
          const channelId = await resolveYouTubeChannelId(settings.social.youtube);

          const xml = await fetchTextWithTimeout(
            `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`,
          );

          ytVideos = parseYouTubeFeed(xml);
        } catch (err) {
          console.error('YouTube kontrol hatası:', err.message);
        }

      const knownYtIds = new Set(db._notifications.youtubeVideoIds);

      const newYtVideos = ytVideos.filter((v) => !knownYtIds.has(v.id));

      if (ytVideos.length) {
        for (const v of ytVideos) {
          knownYtIds.add(v.id);
        }

        db._notifications.youtubeVideoIds = [...knownYtIds].slice(-100);

        stateChanged = true;
      }

      if (!firstRun && newYtVideos.length) {
        for (const video of newYtVideos.reverse()) {
          const embed = new EmbedBuilder()
            .setTitle(video.title)
            .setURL(video.url)
            .setAuthor({
              name: `${video.author} (@${settings.social.youtube}) yeni video paylaştı!`,
            })
            .setColor(0xff0000)
            .setImage(video.thumbnail)
            .setTimestamp();

          await sendVideoNotification(channel, embed);
        }
      }

      for (const handle of settings.social.tiktok) {
        let ttVideos = [];

        try {
          const html = await fetchTextWithTimeout(`https://www.tiktok.com/@${handle}`);

          ttVideos = parseTikTokVideos(html, handle);
        } catch (err) {
          console.error(`TikTok @${handle} kontrol hatası:`, err.message);
          continue;
        }

        if (!Array.isArray(db._notifications.tiktokVideoIds[handle])) {
          db._notifications.tiktokVideoIds[handle] = [];
        }

        const knownTtIds = new Set(db._notifications.tiktokVideoIds[handle]);

        const newTtVideos = ttVideos.filter((v) => !knownTtIds.has(v.id));

        if (ttVideos.length) {
          for (const v of ttVideos) {
            knownTtIds.add(v.id);
          }

          db._notifications.tiktokVideoIds[handle] = [...knownTtIds].slice(-50);

          stateChanged = true;
        }

        if (!firstRun && newTtVideos.length) {
          for (const video of newTtVideos.reverse()) {
            const embed = new EmbedBuilder()
              .setTitle(`@${handle} yeni TikTok videosu paylaştı!`)
              .setURL(video.url)
              .setDescription(`[Videoyu İzle](${video.url})`)
              .setColor(0x111111)
              .setTimestamp();

            await sendVideoNotification(channel, embed);
          }
        }
      }

      if (firstRun) {
        db._notifications.initialized = true;
        stateChanged = true;
      }

      if (stateChanged) saveDB();
    } finally {
      isCheckingFeeds = false;
    }
  }

  // KOMUT SEÇENEKLERİ
  const userOpt = (opt, description) => opt.setName('uye').setDescription(description).setRequired(true);

  const amountOpt = (opt) =>
    opt.setName('miktar').setDescription('Tik miktarı').setMinValue(1).setMaxValue(50).setRequired(true);

  const reasonOpt = (opt) =>
    opt.setName('sebep').setDescription('İşlem sebebi').setMaxLength(500).setRequired(true);

  // SLASH KOMUTLARI
  const commands = [
    new SlashCommandBuilder()
      .setName('panel')
      .setDescription('Bot veya sunucu sahibi için özel web paneli giriş kodu al.'),
    ...musicCommands,
    ...ticketCommands,
    new SlashCommandBuilder()
      .setName('tik-ver')
      .setDescription('Üyeye tik ekler.')
      .addUserOption((o) => userOpt(o, 'Tik verilecek üye'))
      .addIntegerOption(amountOpt)
      .addStringOption(reasonOpt),

    new SlashCommandBuilder()
      .setName('tik-sil')
      .setDescription('Üyeden tik siler.')
      .addUserOption((o) => userOpt(o, 'Tik silinecek üye'))
      .addIntegerOption(amountOpt)
      .addStringOption(reasonOpt),

    new SlashCommandBuilder().setName('tiklerim').setDescription('Tik ve rütbe durumunu gösterir.'),

    new SlashCommandBuilder()
      .setName('tik-bilgi')
      .setDescription('Üyenin tik durumunu gösterir.')
      .addUserOption((o) => userOpt(o, 'Bilgisi görüntülenecek üye')),

    new SlashCommandBuilder().setName('tikler').setDescription('Tik leaderboard sıralamasını gösterir.'),

    new SlashCommandBuilder()
      .setName('liderlik')
      .setDescription('Tik leaderboard sıralamasını gösterir.'),

    new SlashCommandBuilder()
      .setName('terfi')
      .setDescription('Yönetim kararıyla rütbe atar.')
      .addUserOption((o) => userOpt(o, 'Rütbe verilecek üye'))
      .addStringOption((o) =>
        o
          .setName('rutbe')
          .setDescription('Atanacak rütbe')
          .setRequired(true)
          .addChoices(
            ...RANK_NAMES.map((name) => ({
              name,
              value: name,
            })),
          ),
      )
      .addStringOption(reasonOpt),

    new SlashCommandBuilder()
      .setName('tik-gecmisi')
      .setDescription('Üyenin tik işlem geçmişini gösterir.')
      .addUserOption((o) => userOpt(o, 'Geçmişi görüntülenecek üye')),

    new SlashCommandBuilder()
      .setName('bildirim-gonder')
      .setDescription('Manuel YouTube veya TikTok bildirimi gönderir.')
      .addStringOption((o) =>
        o
          .setName('platform')
          .setDescription('Platform')
          .setRequired(true)
          .addChoices({ name: 'YouTube', value: 'youtube' }, { name: 'TikTok', value: 'tiktok' }),
      )
      .addStringOption((o) => o.setName('baglanti').setDescription('Video baglantisi').setRequired(true))
      .addStringOption((o) => o.setName('baslik').setDescription('Baslik').setRequired(false))
      .addStringOption((o) =>
        o.setName('kanal').setDescription('Kanal veya profil adi').setRequired(false),
      ),
    new SlashCommandBuilder()
      .setName('siege')
      .setDescription('Siege ekibine mesajını ve seçtiğin ses kanalını DM ile gönderir.')
      .addChannelOption((o) =>
        o
          .setName('kanal')
          .setDescription('Ekibin toplanacağı ses kanalı')
          .addChannelTypes(ChannelType.GuildVoice)
          .setRequired(true),
      )
      .addStringOption((o) =>
        o
          .setName('mesaj')
          .setDescription('DM ile gönderilecek metin. Boş bırakırsan hazır Siege çağrısı gönderilir.')
          .setMaxLength(2000)
          .setRequired(false),
      ),
    new SlashCommandBuilder()
      .setName('toplanti-planla')
      .setDescription('Canlı toplantı yoklaması planlar.')
      .addStringOption((o) =>
        o.setName('saat').setDescription('Türkiye saati, örnek 20:00 veya 20.00').setRequired(true),
      )
      .addRoleOption((o) =>
        o.setName('ekip').setDescription('Yoklamaya dahil ekip rolü').setRequired(true),
      )
      .addChannelOption((o) =>
        o
          .setName('ses')
          .setDescription('Toplantı ses kanalı')
          .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
          .setRequired(true),
      )
      .addChannelOption((o) =>
        o
          .setName('rapor')
          .setDescription('Yoklama yazı kanalı')
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true),
      )
      .addStringOption((o) => o.setName('tarih').setDescription('YYYY-AA-GG; boşsa bugün')),
    new SlashCommandBuilder().setName('toplanti-bitir').setDescription('Yoklamayı bitirir.'),
  ].map((c) => c.toJSON());

  // DISCORD CLIENT
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });

  const music = new Music(settings, isStaff, activity);
  const tickets = new Tickets({
    db,
    settings,
    save: saveDB,
    staff: isStaff,
    activity,
    mark: markGuardAction,
  });
  let feedTimer;
  function scheduleFeeds(now = false) {
    clearInterval(feedTimer);
    const tick = () =>
      checkSocialNotifications().catch((e) => console.error('Bildirim', e.code || e.name));
    if (settings.social.enabled) {
      if (now) tick();
      feedTimer = setInterval(tick, settings.social.minutes * 60000);
    }
  }
  function changed(section, previous) {
    if (section === 'music') music.reconfigure(previous);
    if (section === 'social') {
      if (
        previous.youtube !== settings.social.youtube ||
        previous.tiktok.join() !== settings.social.tiktok.join()
      ) {
        db._notifications.initialized = false;
        db._notifications.youtubeChannelId = '';
      }
      scheduleFeeds(false);
    }
    activity(
      'settings',
      'Ayarlar kaydedildi · ' +
        { music: 'Müzik', tickets: 'Ticket', social: 'Bildirimler', general: 'Sunucu' }[section],
    );
  }

  // BOT HAZIR OLDUĞUNDA
  async function onBotReady(readyClient) {
    console.log(`${readyClient.user.tag} aktif!`);

    const rest = new REST({ version: '10' }).setToken(TOKEN);

    try {
      await rest.put(Routes.applicationGuildCommands(readyClient.user.id, GUILD_ID), { body: commands });
      console.log(`Slash komutları yüklendi (${commands.length} adet).`);
    } catch (err) {
      console.error('Slash komut hatası:', err);
    }

    const guild = readyClient.guilds.cache.get(GUILD_ID);
    if (!guild) {
      console.error('GUILD_ID ile eşleşen sunucu yok.');
      return;
    }
    activity('system', 'Bot Discord’a bağlandı.');
    for (const t of tickets.live()) if (!guild.channels.cache.has(t.id)) delete tickets.opened[t.id];
    await saveDB();
    scheduleFeeds(true);
    if (settings.general.ranksEnabled) await syncSavedMemberRanks(guild);
  }

  // SIEGE ÇAĞRISI
  // Bu rolü Siege DM'lerini almak isteyen üyelere verin.
  const SIEGE_ROLE_ID = '1459160949675266216';
  let siegeBusy = false;
  let siegeReadyAt = 0;

  async function siegeRecipients(guild) {
    // Önbellekte bulunmayan çevrimdışı üyeleri de al. Liste tamamlanmadan DM gönderme.
    const recipients = [];
    let after = '0';
    while (true) {
      const page = await guild.members.list({ after, limit: 1000 });
      for (const member of page.values()) {
        if (!member.user.bot && member.roles.cache.has(SIEGE_ROLE_ID)) recipients.push(member);
      }
      if (page.size < 1000) return recipients;
      after = page.lastKey();
    }
  }

  async function siegeCommand(i) {
    const voice = i.options.getChannel('kanal', true);
    const customMessage = i.options.getString('mesaj')?.trim();
    const reply = (content) => i.reply({ content, flags: MessageFlags.Ephemeral });
    if (customMessage?.length > 2000) return reply('Mesaj en fazla 2000 karakter olabilir.');
    if (voice.type !== ChannelType.GuildVoice || voice.guildId !== i.guild.id)
      return reply('Bu sunucudan bir ses kanalı seç.');
    if (SIEGE_ROLE_ID === i.guild.id || !i.guild.roles.cache.has(SIEGE_ROLE_ID))
      return reply('Siege rolü bulunamadı. Rol kimliğini kontrol et.');
    if (siegeBusy) return reply('Bir Siege çağrısı zaten gönderiliyor.');
    const remaining = Math.ceil((siegeReadyAt - Date.now()) / 1000);
    if (remaining > 0) return reply(`Yeni bir çağrı için ${remaining} saniye bekle.`);

    siegeBusy = true;
    try {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      let members;
      try {
        members = await siegeRecipients(i.guild);
      } catch (err) {
        console.error('Siege üye listesi alınamadı', err.code || err.name);
        return i.editReply('Üye listesi alınamadı. Hiç DM gönderilmedi. Server Members Intent ayarını kontrol et.');
      }
      if (!members.length) return i.editReply('Siege rolünde DM gönderilecek üye yok.');

      const button = new ButtonBuilder()
        .setLabel('Ses kanalını aç')
        .setStyle(ButtonStyle.Link)
        .setURL(`https://discord.com/channels/${i.guild.id}/${voice.id}`);
      const defaultMessage =
        '⚔️ **Siege var, ekip!**\n' +
        `Hemen **${escapeMarkdown(voice.name)}** ses kanalına girin, birlikte çıkıyoruz!\n` +
        `-# ${escapeMarkdown(i.guild.name)}`;
      const message = {
        content: customMessage || defaultMessage,
        components: [new ActionRowBuilder().addComponents(button)],
        allowedMentions: { parse: [] },
      };

      await i.editReply(`<#${voice.id}> için ${members.length} üyeye Siege çağrısı gönderiliyor…`);
      let sent = 0;
      let failed = 0;
      for (const member of members) {
        try {
          await member.send(message);
          sent++;
        } catch (err) {
          failed++;
          if (err.code !== 50007) console.warn('Siege DM gönderilemedi', err.code || err.name);
        }
      }

      siegeReadyAt = Date.now() + 60_000;
      const summary = `${sent} DM gönderildi, ${failed} DM gönderilemedi.`;
      activity('siege', `Siege · ${voice.name} · ${summary}`);
      return i.editReply(`⚔️ <#${voice.id}> için Siege çağrısı tamamlandı. ${summary}`);
    } finally {
      siegeBusy = false;
    }
  }

  // TOPLANTI YOKLAMA SISTEMI
  const meetingBusy = new Set();
  if (!db._meetings) db._meetings = {};

  function meetingTime(date, time) {
    date = String(date || '').trim();
    time = String(time || '')
      .trim()
      .replace('.', ':');
    if (/^\d:[0-5]\d$/.test(time)) time = '0' + time;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
    const ts = Date.parse(`${date}T${time}:00+03:00`);
    if (!Number.isFinite(ts) || new Date(ts + 10800000).toISOString().slice(0, 16) !== `${date}T${time}`)
      return NaN;
    return ts;
  }

  async function updateMeeting(guild, m, finish = false) {
    const voice = await guild.channels.fetch(m.voiceId);
    const report = await guild.channels.fetch(m.reportId);
    if (!voice?.isVoiceBased() || !report?.isTextBased())
      throw new Error('Toplanti kanallari bulunamadi.');
    if (Date.now() >= m.start && !m.roster) {
      const members = await guild.members.fetch();
      if (!guild.roles.cache.has(m.roleId)) throw new Error('Ekip rolu bulunamadi.');
      m.roster = [...members.values()]
        .filter((x) => !x.user.bot && x.roles.cache.has(m.roleId))
        .map((x) => x.id);
      m.seen = [];
    }
    const active = !!m.roster;
    const present = active
      ? m.roster.filter((id) => guild.voiceStates.cache.get(id)?.channelId === voice.id)
      : [];
    if (active) m.seen = [...new Set([...m.seen, ...present])];
    const absent = active ? m.roster.filter((id) => !present.includes(id)) : [];
    const never = active ? m.roster.filter((id) => !m.seen.includes(id)) : [];
    const lines = (ids) => ids.map((id) => `<@${id}>`).join('\n') || 'Kimse yok.';
    const preview = (ids) =>
      ids.length > 35
        ? lines(ids.slice(0, 35)) + `\n… ve ${ids.length - 35} kişi (tam liste ekte)`
        : lines(ids);
    const embed = new EmbedBuilder()
      .setTitle('👑 BARATHEON | Toplantı Yoklaması')
      .setColor(finish ? 0x808080 : active ? 0xf1c40f : 0x5865f2)
      .setDescription(
        `**Durum:** ${finish ? 'Sona erdi' : active ? 'Canlı yoklama' : 'Başlangıç bekleniyor'}\n**Başlangıç:** <t:${Math.floor(m.start / 1000)}:F>\n**Ses kanalı:** <#${m.voiceId}>\n**Ekip:** <@&${m.roleId}>`,
      )
      .setTimestamp()
      .setFooter({ text: finish ? 'Son yoklama' : '10 saniyede bir güncellenir' });
    if (active)
      embed.addFields(
        { name: 'Toplam ekip', value: String(m.roster.length), inline: true },
        { name: '🟢 Seste', value: String(present.length), inline: true },
        { name: '🔴 Seste değil', value: String(absent.length), inline: true },
        { name: '🔴 Şu an seste olmayanlar', value: preview(absent) },
        { name: '⚪ Henüz hiç görülmeyenler', value: preview(never) },
      );
    const payload = { embeds: [embed], allowedMentions: { parse: [] }, attachments: [], files: [] };
    if (absent.length > 35 || never.length > 35) {
      const full = (ids) =>
        ids.map((id) => `${guild.members.cache.get(id)?.displayName || id} (${id})`).join('\n');
      payload.files.push({
        attachment: Buffer.from(
          `Seste olmayanlar:\n${full(absent)}\n\nHic gorulmeyenler:\n${full(never)}`,
        ),
        name: 'yoklama.txt',
      });
    }
    saveDB();
    let message;
    if (m.messageId) {
      try {
        message = await report.messages.fetch(m.messageId);
      } catch (err) {
        if (err.code !== 10008) throw err;
      }
    }
    if (message) await message.edit(payload);
    else {
      message = await report.send(payload);
      m.messageId = message.id;
    }
    saveDB();
  }

  async function meetingTick() {
    for (const [id, m] of Object.entries(db._meetings)) {
      if (id !== GUILD_ID || meetingBusy.has(id)) continue;
      const guild = client.guilds.cache.get(id);
      if (!guild || !guild.available || !client.isReady()) continue;
      meetingBusy.add(id);
      try {
        await updateMeeting(guild, m);
      } catch (err) {
        console.error('Toplantı yoklama hatası:', err.message);
      } finally {
        meetingBusy.delete(id);
      }
    }
  }

  async function meetingCommand(i) {
    if (!isStaff(i.member))
      return i.reply({ content: 'Bu komut yalnızca yönetim içindir.', flags: MessageFlags.Ephemeral });
    const id = i.guild.id;
    if (!settings.general.meetingsEnabled && i.commandName !== 'toplanti-bitir')
      return i.reply({ content: 'Toplantı planlama kapalı.', flags: MessageFlags.Ephemeral });
    if (meetingBusy.has(id))
      return i.reply({
        content: 'Yoklama güncelleniyor; birkaç saniye sonra tekrar dene.',
        flags: MessageFlags.Ephemeral,
      });
    meetingBusy.add(id);
    try {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      if (i.commandName === 'toplanti-bitir') {
        const m = db._meetings[id];
        if (!m) return i.editReply('Planlanmış toplantı yok.');
        await updateMeeting(i.guild, m, true);
        delete db._meetings[id];
        saveDB();
        return i.editReply('Toplantı kapatıldı, son yoklama kanalda bırakıldı.');
      }
      if (db._meetings[id]) return i.editReply('Önce mevcut toplantıyı /toplanti-bitir ile kapat.');
      const date =
        i.options.getString('tarih')?.trim() ||
        new Date(Date.now() + 10800000).toISOString().slice(0, 10);
      const start = meetingTime(date, i.options.getString('saat'));
      if (!Number.isFinite(start))
        return i.editReply('Tarih örneği: 2026-12-06; saat örneği: 20:00 veya 20.00.');
      const role = i.options.getRole('ekip');
      const voice = i.options.getChannel('ses');
      const report = i.options.getChannel('rapor');
      if (role.id === id) return i.editReply('@everyone yerine ekip rolünü seç.');
      const me = i.guild.members.me;
      if (
        !voice.permissionsFor(me)?.has(PermissionFlagsBits.ViewChannel) ||
        !report
          .permissionsFor(me)
          ?.has([
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.EmbedLinks,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.AttachFiles,
          ])
      )
        return i.editReply(
          'Botun seçilen kanallardaki görüntüleme, mesaj, geçmiş, embed ve dosya izinlerini kontrol et.',
        );
      const m = {
        start,
        roleId: role.id,
        voiceId: voice.id,
        reportId: report.id,
        messageId: null,
        roster: null,
        seen: [],
      };
      await updateMeeting(i.guild, m);
      db._meetings[id] = m;
      saveDB();
      return i.editReply(
        `Toplantı ayarlandı. Yoklama <#${report.id}> kanalında; saat <t:${Math.floor(start / 1000)}:F>.`,
      );
    } finally {
      meetingBusy.delete(id);
    }
  }

  client.on('voiceStateUpdate', (_, state) => {
    if (state.guild.id !== GUILD_ID) return;
    const m = db._meetings[state.guild.id];
    if (
      m?.roster?.includes(state.id) &&
      Date.now() >= m.start &&
      state.channelId === m.voiceId &&
      !m.seen.includes(state.id)
    ) {
      m.seen.push(state.id);
      saveDB();
    }
  });
  client.once(Events.ClientReady, () => {
    void meetingTick();
    setInterval(meetingTick, 10000);
  });
  client.once(Events.ClientReady, onBotReady);

  // KANAL OLUŞTURMA KORUMASI
  client.on('channelCreate', async (channel) => {
    if (channel.guild?.id !== GUILD_ID || !settings.general.guard) return;

    const key = `create:${channel.id}`;
    if (recentGuardActions.has(key)) return;

    const actorInfo = await resolveActor(channel.guild, AuditLogEvent.ChannelCreate, channel.id);

    if (recentGuardActions.has(key) || !actorInfo?.member || actorInfo.user.id === client.user.id)
      return;
    if (actorInfo?.member && hasChannelGuardRole(actorInfo.member)) return;

    try {
      markGuardAction(`delete:${channel.id}`);
      await channel.delete('İzinsiz kanal oluşturma koruması');

      const actorStatus = await kickUnauthorizedActor(
        channel.guild,
        actorInfo,
        'İzinsiz kanal oluşturma girişimi',
      );

      await sendLog(channel.guild, '🛡️ KANAL KORUMASI: İZİNSİZ KANAL SİLİNDİ', [
        {
          name: 'Kanal',
          value: `#${channel.name} (${channel.id})`,
          inline: true,
        },
        {
          name: 'İşlemi Yapan',
          value: actorStatus,
          inline: true,
        },
      ]);
    } catch (err) {
      console.error('İzinsiz kanal silinemedi:', err.message);
    }
  });

  // KANAL SİLME KORUMASI
  client.on('channelDelete', async (channel) => {
    if (channel.guild?.id !== GUILD_ID) return;
    const wasTicket = !!tickets.opened[channel.id];
    if (!settings.general.guard || recentGuardActions.has('delete:' + channel.id)) {
      if (wasTicket && !tickets.busy.has('channel:' + channel.id)) {
        delete tickets.opened[channel.id];
        await saveDB();
      }
      return;
    }

    const key = `delete:${channel.id}`;
    if (recentGuardActions.has(key)) return;

    const actorInfo = await resolveActor(channel.guild, AuditLogEvent.ChannelDelete, channel.id);

    if (recentGuardActions.has(key)) return;
    if (
      !actorInfo?.member ||
      actorInfo.user.id === client.user.id ||
      hasChannelGuardRole(actorInfo.member)
    ) {
      if (wasTicket && !tickets.busy.has('channel:' + channel.id)) {
        delete tickets.opened[channel.id];
        await saveDB();
      }
      return;
    }

    try {
      const overwrites = serializeOverwrites(channel).map((ow) => ({
        id: ow.id,
        type: ow.type,
        allow: BigInt(ow.allow),
        deny: BigInt(ow.deny),
      }));

      const createOptions = {
        name: channel.name,
        type: channel.type,
        parent: channel.parentId || null,
        position: channel.position,
        permissionOverwrites: overwrites,
        reason: 'İzinsiz kanal silme koruması - kanal geri yüklendi',
      };

      if ('topic' in channel && channel.topic) {
        createOptions.topic = channel.topic;
      }

      if ('nsfw' in channel) {
        createOptions.nsfw = channel.nsfw;
      }

      if ('rateLimitPerUser' in channel) {
        createOptions.rateLimitPerUser = channel.rateLimitPerUser;
      }

      if (channel.type === ChannelType.GuildVoice || channel.type === ChannelType.GuildStageVoice) {
        if ('bitrate' in channel) createOptions.bitrate = channel.bitrate;
        if ('userLimit' in channel) createOptions.userLimit = channel.userLimit;
      }

      const restored = await channel.guild.channels.create(createOptions);
      if (wasTicket) {
        const t = tickets.opened[channel.id];
        delete tickets.opened[channel.id];
        tickets.opened[restored.id] = { ...t, id: restored.id };
        await saveDB();
      }
      markGuardAction(`create:${restored.id}`);

      const actorStatus = await kickUnauthorizedActor(
        channel.guild,
        actorInfo,
        'İzinsiz kanal silme girişimi',
      );

      await sendLog(channel.guild, '🛡️ KANAL KORUMASI: SİLİNEN KANAL GERİ YÜKLENDİ', [
        {
          name: 'Eski Kanal',
          value: `#${channel.name}`,
          inline: true,
        },
        {
          name: 'Yeni Kanal',
          value: `<#${restored.id}>`,
          inline: true,
        },
        {
          name: 'Silen Kişi',
          value: actorStatus,
          inline: true,
        },
      ]);
    } catch (err) {
      console.error('Silinen kanal geri yüklenemedi:', err.message);
    }
  });

  // KANAL DÜZENLEME VE İZİN DEĞİŞTİRME KORUMASI
  client.on('channelUpdate', async (oldChannel, newChannel) => {
    if (newChannel.guild?.id !== GUILD_ID || !settings.general.guard) return;

    const key = `update:${newChannel.id}`;
    if (recentGuardActions.has(key)) return;

    const actorInfo =
      (await resolveActor(newChannel.guild, AuditLogEvent.ChannelUpdate, newChannel.id)) ||
      (await resolveActor(newChannel.guild, AuditLogEvent.ChannelOverwriteUpdate, newChannel.id)) ||
      (await resolveActor(newChannel.guild, AuditLogEvent.ChannelOverwriteCreate, newChannel.id)) ||
      (await resolveActor(newChannel.guild, AuditLogEvent.ChannelOverwriteDelete, newChannel.id));

    if (recentGuardActions.has(key) || !actorInfo?.member || actorInfo.user.id === client.user.id)
      return;
    if (actorInfo?.member && hasChannelGuardRole(actorInfo.member)) return;

    const oldOverwrites = JSON.stringify(serializeOverwrites(oldChannel));
    const newOverwrites = JSON.stringify(serializeOverwrites(newChannel));

    const permsChanged = oldOverwrites !== newOverwrites;
    const propsChanged =
      oldChannel.name !== newChannel.name ||
      oldChannel.parentId !== newChannel.parentId ||
      ('topic' in oldChannel && 'topic' in newChannel && oldChannel.topic !== newChannel.topic) ||
      ('nsfw' in oldChannel && 'nsfw' in newChannel && oldChannel.nsfw !== newChannel.nsfw) ||
      ('rateLimitPerUser' in oldChannel &&
        'rateLimitPerUser' in newChannel &&
        oldChannel.rateLimitPerUser !== newChannel.rateLimitPerUser) ||
      ('bitrate' in oldChannel &&
        'bitrate' in newChannel &&
        oldChannel.bitrate !== newChannel.bitrate) ||
      ('userLimit' in oldChannel &&
        'userLimit' in newChannel &&
        oldChannel.userLimit !== newChannel.userLimit);

    if (!permsChanged && !propsChanged) return;

    try {
      markGuardAction(key);

      const editPayload = {
        name: oldChannel.name,
        parent: oldChannel.parentId || null,
        reason: 'İzinsiz kanal/izin değişikliği geri alındı',
      };

      if ('topic' in oldChannel) {
        editPayload.topic = oldChannel.topic || null;
      }

      if ('nsfw' in oldChannel) {
        editPayload.nsfw = oldChannel.nsfw;
      }

      if ('rateLimitPerUser' in oldChannel) {
        editPayload.rateLimitPerUser = oldChannel.rateLimitPerUser;
      }

      if (
        oldChannel.type === ChannelType.GuildVoice ||
        oldChannel.type === ChannelType.GuildStageVoice
      ) {
        if ('bitrate' in oldChannel) editPayload.bitrate = oldChannel.bitrate;
        if ('userLimit' in oldChannel) editPayload.userLimit = oldChannel.userLimit;
      }

      if (permsChanged) {
        editPayload.permissionOverwrites = serializeOverwrites(oldChannel).map((ow) => ({
          id: ow.id,
          type: ow.type,
          allow: BigInt(ow.allow),
          deny: BigInt(ow.deny),
        }));
      }

      await newChannel.edit(editPayload);

      const actorStatus = await kickUnauthorizedActor(
        newChannel.guild,
        actorInfo,
        'İzinsiz kanal veya kanal izni değiştirme girişimi',
      );

      const changes = [];
      if (propsChanged) changes.push('Kanal ayarları/adı');
      if (permsChanged) changes.push('Kanal izinleri');

      await sendLog(newChannel.guild, '🛡️ KANAL KORUMASI: İZİNSİZ DEĞİŞİKLİK GERİ ALINDI', [
        {
          name: 'Kanal',
          value: `<#${newChannel.id}>`,
          inline: true,
        },
        {
          name: 'Müdahale',
          value: changes.join(' + '),
          inline: true,
        },
        {
          name: 'İşlemi Yapan',
          value: actorStatus,
          inline: true,
        },
      ]);
    } catch (err) {
      console.error('Kanal değişikliği geri alınamadı:', err.message);
    }
  });

  // BRTH KOMUTU
  client.on('messageCreate', async (message) => {
    if (
      message.guild?.id !== GUILD_ID ||
      message.author.bot ||
      message.content.trim().toLowerCase() !== '!brth'
    )
      return;

    try {
      const members = await message.guild.members.fetch();

      const count = members.filter(
        (m) =>
          !m.user.bot &&
          m.user.primaryGuild?.identityEnabled === true &&
          m.user.primaryGuild?.tag?.toUpperCase() === settings.general.tag.toUpperCase(),
      ).size;

      await message.reply(
        `Şu anda **${settings.general.tag}** sunucu etiketini aktif kullanan **${count}** üye var.`,
      );
    } catch (err) {
      console.error('BRTH sayım hatası:', err);

      await message.reply('Üyeler veya sunucu etiketleri okunamadı.');
    }
  });

  // YENİ KATILAN ÜYENİN ESKİ TİKLERİNİ VE RÜTBESİNİ KONTROL ET
  client.on('guildMemberAdd', async (member) => {
    if (member.guild.id !== GUILD_ID || !settings.general.ranksEnabled) return;
    const key = `${member.guild.id}_${member.id}`;
    const data = db[key];

    if (!data || typeof data.ticks !== 'number') return;

    if (!data.manualRank) {
      data.rank = eligibleRank(data.ticks);
    }

    const roleError = await syncRank(member, data.rank);

    if (roleError) {
      console.warn(`[Yeni üye rütbe senkronizasyonu] ${member.user.tag}: ${roleError}`);
    } else {
      saveDB();
    }
  });

  // TÜM SLASH KOMUTLAR
  async function runCommand(interaction, panel = false) {
    if (interaction.guild?.id !== GUILD_ID) return;
    if (
      !panel &&
      !interaction.isChatInputCommand() &&
      !(interaction.isButton() && interaction.customId.startsWith('brth:'))
    )
      return;

    try {
      const command = interaction.commandName;
      if (!panel) {
        if (command === 'panel') return await access.issue(interaction);
        const isMusic =
          musicCommands.some((c) => c.name === command) ||
          (interaction.isButton() && interaction.customId.startsWith('brth:music:'));
        if (isMusic || interaction.isButton() || ticketCommands.some((c) => c.name === command)) {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          return await (isMusic ? music : tickets).handle(interaction);
        }
      }
      if (
        [
          'tik-ver',
          'tik-sil',
          'terfi',
          'tiklerim',
          'tik-bilgi',
          'tikler',
          'liderlik',
          'tik-gecmisi',
        ].includes(command)
      )
        check(settings.general.ranksEnabled, 'Tik ve rütbe sistemi kapalı.');
      if (['toplanti-planla', 'toplanti-bitir'].includes(command))
        return await meetingCommand(interaction);

      if (
        ['tik-ver', 'tik-sil', 'terfi', 'tik-gecmisi', 'bildirim-gonder', 'siege'].includes(command) &&
        !isStaff(interaction.member)
      ) {
        return await interaction.reply({
          content: 'Bu komut yalnızca yönetim içindir.',
          flags: MessageFlags.Ephemeral,
        });
      }

      if (command === 'siege') return await siegeCommand(interaction);

      // MANUEL BİLDİRİM
      if (command === 'bildirim-gonder') {
        const platform = interaction.options.getString('platform');
        const url = interaction.options.getString('baglanti').trim();
        const customTitle = interaction.options.getString('baslik')?.trim() || '';
        const customChannel = interaction.options.getString('kanal')?.trim() || '';

        if (!isValidHttpUrl(url)) {
          return await interaction.reply({
            content: 'Geçerli bir bağlantı girin.',
            flags: MessageFlags.Ephemeral,
          });
        }

        const channel = await getNotificationChannel();

        if (!channel) {
          return await interaction.reply({
            content: 'Bildirim kanalı bulunamadı.',
            flags: MessageFlags.Ephemeral,
          });
        }

        let embed;

        if (platform === 'youtube') {
          const channelLabel = customChannel || `@${settings.social.youtube}`;
          const videoId = extractYouTubeVideoId(url);

          embed = new EmbedBuilder()
            .setTitle(customTitle || 'Yeni YouTube Videosu')
            .setURL(url)
            .setAuthor({
              name: `${channelLabel} yeni video paylaştı!`,
            })
            .setColor(0xff0000)
            .setTimestamp();

          if (videoId) {
            embed.setImage(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);
          }
        } else {
          const handleClean = (customChannel || 'TikTok').replace(/^@+/, '');

          embed = new EmbedBuilder()
            .setTitle(customTitle || `@${handleClean} yeni TikTok videosu paylaştı!`)
            .setURL(url)
            .setDescription(`[Videoyu İzle](${url})`)
            .setColor(0x111111)
            .setTimestamp();
        }

        await sendVideoNotification(channel, embed);

        return await interaction.reply({
          content: `✅ Bildirim <#${channel.id}> kanalına gönderildi.`,
          flags: MessageFlags.Ephemeral,
        });
      }

      // TİK VER / TİK SİL / TERFİ
      if (command === 'tik-ver' || command === 'tik-sil' || command === 'terfi') {
        await interaction.deferReply();

        const user = interaction.options.getUser('uye');

        const member = await interaction.guild.members.fetch(user.id).catch(() => null);

        if (!member) {
          return await interaction.editReply('Üye sunucuda bulunamadı.');
        }

        const data = getData(interaction.guild.id, user.id);
        const reason = interaction.options.getString('sebep');
        const oldRank = data.rank;

        let action;

        if (command === 'terfi') {
          data.rank = interaction.options.getString('rutbe');
          data.manualRank = true;

          action = `Rütbe değişti: ${oldRank} → ${data.rank}`;
        } else {
          const amount = interaction.options.getInteger('miktar');
          const before = data.ticks;

          data.ticks = command === 'tik-ver' ? before + amount : Math.max(0, before - amount);

          const actual = Math.abs(data.ticks - before);

          action = command === 'tik-ver' ? `Tik eklendi (+${actual})` : `Tik silindi (-${actual})`;

          if (!data.manualRank) {
            data.rank = eligibleRank(data.ticks);
          }
        }

        record(data, action, reason, interaction.user.id);
        activity('ranks', member.displayName + ' · ' + action);
        await saveDB();

        const roleError = await syncRank(member, data.rank);

        await sendLog(
          interaction.guild,
          command === 'terfi' ? '👑 BARATHEON RÜTBE DEĞİŞİKLİĞİ' : '👑 BARATHEON TİK KAYDI',
          [
            {
              name: 'Üye',
              value: `<@${user.id}>`,
              inline: true,
            },
            {
              name: 'İşlem',
              value: action,
              inline: true,
            },
            {
              name: 'Toplam Tik',
              value: data.ticks,
              inline: true,
            },
            {
              name: 'Rütbe',
              value: data.rank,
              inline: true,
            },
            {
              name: 'Sebep',
              value: reason,
            },
            {
              name: 'İşlemi Yapan',
              value: panel ? 'Yönetim paneli' : `<@${interaction.user.id}>`,
            },
          ],
        );

        return await interaction.editReply(
          `✅ <@${user.id}> — ${action}. Toplam: **${data.ticks} tik** | Rütbe: **${data.rank}**${roleError ? `\n⚠️ ${roleError}` : ''}`,
        );
      }

      // TİK BİLGİSİ
      if (command === 'tiklerim' || command === 'tik-bilgi') {
        const user = command === 'tiklerim' ? interaction.user : interaction.options.getUser('uye');

        const data = getData(interaction.guild.id, user.id);

        const next = data.manualRank
          ? null
          : RANKS.find((r) => r.threshold !== null && r.threshold > data.ticks);

        const embed = new EmbedBuilder()
          .setTitle(`👑 ${user.username} — Tik Bilgisi`)
          .setColor(0xf1c40f)
          .addFields(
            {
              name: 'Üye',
              value: `<@${user.id}>`,
              inline: true,
            },
            {
              name: 'Toplam Tik',
              value: String(data.ticks),
              inline: true,
            },
            {
              name: 'Rütbe',
              value: data.rank,
              inline: true,
            },
            {
              name: 'Sonraki Rütbe',
              value: next
                ? `${next.name} — ${next.threshold - data.ticks} tik kaldı`
                : 'Yönetim değerlendirmesi',
            },
          );

        if (command === 'tik-bilgi') {
          embed.addFields({
            name: 'Son İşlemler',
            value:
              data.history
                .slice(0, 5)
                .map((h) => `${h.date} — ${h.action}`)
                .join('\n') || 'Kayıt yok.',
          });
        }

        return await interaction.reply({
          embeds: [embed],
          flags: MessageFlags.Ephemeral,
        });
      }

      // TİKLER LEADERBOARD
      if (command === 'liderlik' || command === 'tikler') {
        const prefix = `${interaction.guild.id}_`;

        const entries = Object.entries(db)
          .filter(
            ([key, data]) =>
              !key.startsWith('_') &&
              key.startsWith(prefix) &&
              typeof data.ticks === 'number' &&
              data.ticks > 0,
          )
          .map(([key, data]) => ({
            userId: key.slice(prefix.length),
            ...data,
          }))
          .sort((a, b) => b.ticks - a.ticks)
          .slice(0, 10);

        if (!entries.length) {
          return await interaction.reply('Henüz tik kaydı yok.');
        }

        const lines = entries.map(
          (r, i) => `**${i + 1}.** <@${r.userId}> — **${r.ticks} tik** · ${r.rank}`,
        );

        const embed = new EmbedBuilder()
          .setTitle('🏆 Baratheon Tik Sıralaması')
          .setDescription(lines.join('\n'))
          .setColor(0xf1c40f)
          .setFooter({
            text: 'Baratheon Tik Leaderboard',
          })
          .setTimestamp();

        return await interaction.reply({
          embeds: [embed],
        });
      }

      // TİK GEÇMİŞİ
      if (command === 'tik-gecmisi') {
        const user = interaction.options.getUser('uye');
        const data = getData(interaction.guild.id, user.id);

        if (!data.history.length) {
          return await interaction.reply({
            content: 'Bu üyenin işlem geçmişi bulunmuyor.',
            flags: MessageFlags.Ephemeral,
          });
        }

        const lines = data.history
          .slice(0, 15)
          .map((h) => `**${h.date}** ${h.action} — ${h.reason} · ${h.actor}`);

        const description = lines.join('\n').slice(0, 4000);

        return await interaction.reply({
          embeds: [
            new EmbedBuilder()
              .setTitle(`📜 ${user.username} — Tik Geçmişi`)
              .setDescription(description)
              .setColor(0x5865f2),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }
    } catch (err) {
      if (panel) throw err;
      if (!err.public) console.error('Komut hatası:', err.code || err.name);

      const payload = {
        content: err.public
          ? err.message
          : 'İşlem yapılamadı. Discord izinlerini ve botun rol sırasını kontrol et.',
        flags: MessageFlags.Ephemeral,
      };

      if (interaction.deferred) {
        await interaction
          .editReply({
            content: payload.content,
          })
          .catch(() => {});
      } else if (interaction.replied) {
        await interaction.followUp(payload).catch(() => {});
      } else {
        await interaction.reply(payload).catch(() => {});
      }
    }
  }
  client.on('interactionCreate', (i) => runCommand(i));

  // Panel ve Discord aynı tik, bildirim ve yoklama iş kurallarını kullanır.
  async function management(guild, command, fields) {
    check(
      ['tik-ver', 'tik-sil', 'terfi', 'bildirim-gonder', 'toplanti-planla', 'toplanti-bitir'].includes(
        command,
      ),
      'Geçersiz işlem.',
    );
    if (['tik-ver', 'tik-sil', 'terfi'].includes(command)) {
      check(id.safeParse(fields.uye).success, 'Üye kimliğini kontrol et.');
      check(
        typeof fields.sebep === 'string' && fields.sebep.trim() && fields.sebep.length <= 500,
        'İşlem sebebi gerekli.',
      );
      if (command === 'terfi') check(RANK_NAMES.includes(fields.rutbe), 'Geçerli bir rütbe seç.');
      else
        check(
          Number.isInteger(fields.miktar) && fields.miktar >= 1 && fields.miktar <= 50,
          'Tik miktarı 1–50 arasında olmalı.',
        );
    }
    if (command === 'bildirim-gonder') {
      check(
        ['youtube', 'tiktok'].includes(fields.platform) &&
          typeof fields.baglanti === 'string' &&
          fields.baglanti.length <= 1800 &&
          /^https:\/\//.test(fields.baglanti),
        'Geçerli bir HTTPS bağlantısı gir.',
      );
      check(
        typeof fields.baslik === 'string' &&
          fields.baslik.length <= 200 &&
          typeof fields.kanal === 'string' &&
          fields.kanal.length <= 100,
        'Başlığı ve kanal adını kontrol et.',
      );
    }
    if (command === 'toplanti-planla') {
      check(
        guild.roles.cache.has(fields.ekip) &&
          guild.channels.cache.get(fields.ses)?.type === ChannelType.GuildVoice &&
          guild.channels.cache.get(fields.rapor)?.type === ChannelType.GuildText,
        'Toplantı rolünü ve kanalları seç.',
      );
    }
    const reply = (x) => (typeof x === 'string' ? x : x.content);
    const resulting = await runCommand(
      {
        guild,
        commandName: command,
        user: { id: 'panel' },
        member: { permissions: { has: (p) => p === PermissionFlagsBits.Administrator } },
        options: {
          getString: (k) => fields[k],
          getInteger: (k) => fields[k],
          getUser: (k) => ({ id: fields[k] }),
          getRole: (k) => guild.roles.cache.get(fields[k]),
          getChannel: (k) => guild.channels.cache.get(fields[k]),
        },
        deferReply: async () => {},
        reply,
        editReply: reply,
      },
      true,
    );
    return resulting || 'İşlem tamamlandı.';
  }
  const app = createApp({
    access,
    client,
    guildId: GUILD_ID,
    settings,
    music,
    tickets,
    storage,
    changed,
    management,
    ranks: RANK_NAMES,
  });
  const server = app.listen(Number(process.env.PORT || 3000), '0.0.0.0', () =>
    console.log('Baratheon web sunucusu aktif.'),
  );
  console.log('Panel girişi için Discord’da /panel kullan.');
  let shuttingDown = false;
  async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(feedTimer);
    server.close();
    music.stop();
    await client.destroy();
    await storage.end();
    process.exit(0);
  }
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  await client.login(TOKEN);
  return { client, server, storage, settings, music, tickets, management, commands };
}
module.exports = { main, resolveGuild };
if (require.main === module)
  main().catch((err) => {
    console.error(
      'Başlatılamadı',
      err.code ||
        (err.message?.includes('TOKEN') || err.message?.includes('GUILD_ID') ? err.message : err.name),
    );
    process.exit(1);
  });
