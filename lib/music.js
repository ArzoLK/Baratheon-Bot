'use strict';
const voice = require('@discordjs/voice');
const {
  ChannelType,
  PermissionFlagsBits: P,
  SlashCommandBuilder,
  ButtonBuilder,
  ButtonStyle,
  ActionRowBuilder,
  Routes,
} = require('discord.js');
const { randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const { setTimeout: delay } = require('node:timers/promises');
const { check } = require('./settings');
const { source, decode } = require('./audio');
const { MediaQueue, youtube, video } = require('./rhythm');

const commands = [
  new SlashCommandBuilder()
    .setName('cal')
    .setDescription('Şarkı adı, YouTube videosu veya listesi, SoundCloud ya da Discord ses dosyası çal.')
    .addStringOption((o) =>
      o.setName('sarki').setDescription('Şarkı adı veya bağlantı').setMaxLength(2500),
    )
    .addAttachmentOption((o) =>
      o.setName('dosya').setDescription('MP3, WAV, OGG, FLAC, M4A, WebM veya Opus'),
    ),
  new SlashCommandBuilder()
    .setName('ara')
    .setDescription('YouTube’da ara ve ilk üç sonuçtan birini çal.')
    .addStringOption((o) =>
      o.setName('sarki').setDescription('Sanatçı ve şarkı adı').setMaxLength(180).setRequired(true),
    ),
  ...Object.entries({
    sestest: 'Dış kaynağa bağlanmadan ses kanalında iki kısa nota çal.',
    duraklat: 'Müziği duraklat.',
    devam: 'Müziği sürdür.',
    atla: 'Sıradaki parçaya geç.',
    durdur: 'Sırayı temizle ve ayrıl.',
    sira: 'Çalan parçayı ve sırayı göster.',
    karistir: 'Bekleyen parçaları karıştır.',
  }).map(([name, description]) => new SlashCommandBuilder().setName(name).setDescription(description)),
  new SlashCommandBuilder()
    .setName('ses')
    .setDescription('Ses düzeyini ayarla.')
    .addIntegerOption((o) =>
      o.setName('yuzde').setDescription('0–150').setMinValue(0).setMaxValue(150).setRequired(true),
    ),
  new SlashCommandBuilder()
    .setName('tekrar')
    .setDescription('Tekrar modunu değiştir.')
    .addStringOption((o) =>
      o
        .setName('mod')
        .setDescription('Tekrar modu')
        .setRequired(true)
        .addChoices(
          { name: 'Kapalı', value: 'off' },
          { name: 'Parça', value: 'one' },
          { name: 'Sıra', value: 'all' },
        ),
    ),
];
const actions = {
  cal: 'add',
  sestest: 'test',
  duraklat: 'pause',
  devam: 'resume',
  atla: 'skip',
  durdur: 'stop',
  sira: 'list',
  karistir: 'shuffle',
  ses: 'volume',
  tekrar: 'repeat',
};
function buttons(entries) {
  return [
    new ActionRowBuilder().addComponents(
      entries.map(([id, text, style]) =>
        new ButtonBuilder()
          .setCustomId('brth:music:' + id)
          .setLabel(text)
          .setStyle(style || ButtonStyle.Secondary),
      ),
    ),
  ];
}
function controls(run) {
  return buttons([
    ['pause:' + run, 'Duraklat'],
    ['resume:' + run, 'Devam', ButtonStyle.Primary],
    ['skip:' + run, 'Atla'],
    ['stop:' + run, 'Durdur', ButtonStyle.Danger],
  ]);
}
// Two quiet notes at 48 kHz through the same stereo PCM, volume and Opus chain.
function chime() {
  const samples = Buffer.alloc(48000 * 2 * 4);
  for (let i = 0; i < samples.length / 4; i++) {
    const t = i / 48000;
    const offset = t % 1;
    const envelope = Math.min(1, offset * 40) * Math.max(0, 1 - offset * 1.2);
    const value = Math.round(6000 * envelope * Math.sin(2 * Math.PI * (t < 1 ? 440 : 660) * offset));
    samples.writeInt16LE(value, i * 4);
    samples.writeInt16LE(value, i * 4 + 2);
  }
  const stream = Readable.from([samples], { objectMode: false });
  return { stream, stop: () => stream.destroy() };
}
function packets(conn) {
  return conn.state.networking?.state?.connectionData?.packetsPlayed;
}
// A cached voice flag at join time must never stop playback or empty the queue.
// Check the current Discord session only for diagnostics during the two test notes.
async function mutedTestSession(channel, signal) {
  const { guild } = channel;
  const me = guild.members.me;
  const state = me?.voice;
  if (!state?.sessionId || state.channelId !== channel.id || state.serverMute !== true) return;
  const session = state.sessionId;
  try {
    const fresh = await guild.client.rest.get(Routes.guildVoiceState(guild.id, '@me'), { signal });
    if (
      !signal.aborted &&
      fresh.user_id === me.id &&
      fresh.channel_id === channel.id &&
      fresh.session_id === session &&
      fresh.mute === true
    )
      return session;
  } catch {
    // A failed diagnostic doesn't say anything about the user's ability to hear the audio.
  }
}
const noPackets = 'Ses hazır ama Discord’a ses paketi gönderilemedi. /sestest ile bağlantıyı dene.';
const pick = (t) =>
  t && { title: t.playingTitle || t.title, by: t.by, id: t.id, kind: t.playingVia || t.kind };
class Music {
  constructor(settings, staff, activity, api = voice, openAudio = decode, catalog = youtube) {
    this.settings = settings;
    this.staff = staff;
    this.activity = activity;
    this.api = api;
    this.openAudio = openAudio;
    this.catalog = catalog;
    this.volume = settings.music.volume;
    this.queue = new MediaQueue();
    this.versions = new Map();
    this.current = null;
    this.repeat = 'off';
    this.player = api.createAudioPlayer({
      behaviors: { noSubscriber: voice.NoSubscriberBehavior.Pause, maxMissedFrames: 125 },
    });
    this.player.on(voice.AudioPlayerStatus.Idle, (old) => {
      if (!this.current || old.resource !== this.resource) return;
      if (
        this.phase &&
        Number.isFinite(this.startPackets) &&
        !(packets(this.conn) > this.startPackets)
      ) {
        this.fail(noPackets, true);
        return;
      }
      if (this.current.kind === 'test') {
        const count = packets(this.conn) - this.startPackets;
        const result =
          Number.isFinite(count) && count > 0 ? ' Oynatıcı ' + count + ' ses paketi gönderdi.' : '';
        const state = this.channel.guild.members.me?.voice;
        const hint =
          state?.sessionId &&
          state.sessionId === this.current.mutedSession &&
          state.channelId === this.channel.id &&
          state.serverMute === true
            ? ' Discord bu kanaldaki test sırasında sunucu susturması bildirdi.'
            : ' İki nota duyduysan /cal ile bir şarkı seçebilirsin.';
        const msg = 'Ses testi bitti.' + result + hint;
        this.current.notify?.(msg);
        this.tell(msg);
      }
      this.next(true);
    });
    this.player.on('error', (e) => {
      if (this.current && this.resource === e.resource) this.fail('Ses akışı kesildi.');
    });
  }
  state() {
    return {
      current: pick(this.current),
      queue: Array.from(this.queue, pick),
      phase: this.phase || '',
      volume: this.volume,
      repeat: this.repeat,
      voice: this.channel?.id || '',
      status: this.current ? this.player.state.status : 'idle',
      seconds: Math.floor((this.resource?.playbackDuration || 0) / 1000),
      error: this.lastError || '',
    };
  }
  tell(message, force = false, components = []) {
    this.activity('music', message);
    if (this.report?.send && (force || this.settings.music.announce))
      this.report
        .send({ content: message, components, allowedMentions: { parse: [] } })
        .catch(() => console.warn('[Müzik] discord announce failed'));
  }
  fail(message, disconnect = false, versions = []) {
    this.lastError = message;
    const components = [];
    const row = new ActionRowBuilder();
    const url = this.current?.resolvedUrl || this.current?.input;
    if (!disconnect && /^https:\/\/www\.youtube\.com\/watch\?v=[a-zA-Z0-9_-]{11}$/.test(url || ''))
      row.addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('YouTube’da aç').setURL(url),
      );
    for (const [index, item] of versions.entries()) {
      const key = randomUUID();
      if (this.versions.size >= 40) this.versions.delete(this.versions.keys().next().value);
      this.versions.set(key, { item, expires: Date.now() + 10 * 60 * 1000 });
      row.addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Primary)
          .setLabel(index + 1 + '. sürümü çal')
          .setCustomId('brth:music:version:' + key),
      );
    }
    if (row.components.length) components.push(row);
    this.current?.notify?.(message, components);
    this.tell(message, true, components);
    if (disconnect) this.stop(message);
    else this.next(false);
  }
  clearTrack() {
    clearTimeout(this.timer);
    this.current = null;
    this.startPackets = undefined;
    this.phase = '';
    this.waiting?.abort();
    this.resource = null;
    this.audio?.stop();
    this.audio = null;
    this.player.stop(true);
  }
  stop(reason) {
    for (const track of this.queue) track.notify?.(reason || 'Sıra temizlendi.');
    if (!reason && this.phase) this.current?.notify?.('Oynatma iptal edildi.');
    this.queue.clear();
    this.clearTrack();
    const conn = this.conn;
    this.conn = this.channel = this.report = null;
    this.repeat = 'off';
    if (conn && conn.state.status !== voice.VoiceConnectionStatus.Destroyed) conn.destroy();
  }
  next(finished) {
    const old = this.current;
    this.clearTrack();
    if (finished && old && old.kind !== 'test') {
      delete old.notify;
      if (this.repeat === 'one') this.queue.unshift(old);
      if (this.repeat === 'all') this.queue.enqueue(old);
    }
    const track = this.queue.dequeue();
    if (!track) {
      if (this.conn) this.timer = setTimeout(() => this.stop(), this.settings.music.idle * 1000);
      return;
    }
    this.current = track;
    delete track.playingTitle;
    delete track.playingVia;
    const conn = this.conn;
    const active = () => this.current === track && this.conn === conn && this.runId === run;
    const run = (this.runId = randomUUID());
    const waiting = (this.waiting = new AbortController());
    const deadline = (ms) => AbortSignal.any([waiting.signal, AbortSignal.timeout(ms)]);
    const progress = (phase) => {
      if (!active()) return;
      this.phase = phase;
      track.notify?.(phase + '… · ' + track.title);
    };
    progress('Ses kanalına bağlanılıyor');
    this.api
      .entersState(conn, voice.VoiceConnectionStatus.Ready, deadline(20000))
      .then(() => {
        if (!active()) return;
        if (!this.volume) {
          this.fail('Ses düzeyi %0. /ses yuzde:65 ile sesi aç ve tekrar dene.', true);
          return;
        }
        console.info('[Müzik] discord ready');
        const startPackets = (this.startPackets = packets(conn));
        this.audio =
          track.kind === 'test'
            ? chime()
            : this.openAudio(
                track,
                (message, versions) => {
                  if (active()) this.fail(message, false, versions);
                },
                this.settings.music,
                progress,
              );
        this.resource = this.api.createAudioResource(this.audio.stream, {
          inputType: voice.StreamType.Raw,
          inlineVolume: true,
        });
        this.resource.volume.setVolume(this.volume / 100);
        this.player.play(this.resource);
        return this.api
          .entersState(this.player, voice.AudioPlayerStatus.Playing, deadline(65000))
          .then(async () => {
            if (Number.isFinite(startPackets)) {
              // Playing fires when the stream becomes readable, before a packet is sent.
              for (let i = 0; i < 20 && !(packets(conn) > startPackets); i++)
                await delay(100, undefined, { signal: waiting.signal });
              if (!active()) return;
              if (!(packets(conn) > startPackets)) {
                this.fail(noPackets, true);
                return;
              }
            }
            if (active()) {
              this.phase = '';
              this.lastError = '';
              console.info(
                '[Müzik] discord playing',
                Number.isFinite(startPackets) ? 'packets=' + (packets(conn) - startPackets) : '',
              );
              const provider =
                track.playingVia === 'soundcloud'
                  ? 'SoundCloud · '
                  : track.playingVia === 'audius'
                    ? 'Audius · '
                    : '';
              const duration =
                track.duration && !provider
                  ? ' · ' +
                    Math.floor(track.duration / 60) +
                    ':' +
                    String(track.duration % 60).padStart(2, '0')
                  : '';
              const message =
                track.kind === 'test'
                  ? 'İki test notası çalınıyor.'
                  : 'Şimdi çalıyor · ' + provider + (track.playingTitle || track.title) + duration;
              track.notify?.(message);
              if (track.kind === 'test') {
                void mutedTestSession(this.channel, waiting.signal).then((session) => {
                  if (active()) track.mutedSession = session;
                });
              } else this.tell(message + ' · ' + track.by, false, controls(run));
            }
          });
      })
      .catch(() => {
        if (!active()) return;
        console.warn('[Müzik] discord startup failed', conn.state.status, this.player.state.status);
        if (conn.state.status !== voice.VoiceConnectionStatus.Ready)
          this.fail('Ses bağlantısı kurulamadı. Kanal izinlerini ve UDP erişimini kontrol et.', true);
        else this.fail('Oynatıcı ses alamadı. /sestest ile Discord bağlantısını kontrol et.');
      });
  }
  reconfigure(previous) {
    const cfg = this.settings.music;
    if (!cfg.enabled || (cfg.voice && this.channel && this.channel.id !== cfg.voice)) this.stop();
    if (cfg.volume !== previous.volume) this.setVolume(cfg.volume);
    const allowed = (t) =>
      t.kind === 'test' ||
      (t.kind === 'file' ? cfg.attachments : !!cfg[t.kind] && (!t.playingVia || !!cfg[t.playingVia]));
    this.queue = this.queue.filter(allowed);
    if (this.current && !allowed(this.current)) this.next(false);
    else if (
      ((previous.soundcloud && !cfg.soundcloud) || (previous.audius && !cfg.audius)) &&
      (this.current?.kind === 'youtube' || this.current?.query) &&
      !this.current.playingVia
    ) {
      this.queue.unshift(this.current);
      this.next(false);
    }
    if (this.channel && previous.text !== cfg.text)
      this.report = this.channel.guild.channels.cache.get(cfg.text);
  }
  setVolume(n) {
    check(Number.isInteger(n) && n >= 0 && n <= 150, 'Ses 0–150 arasında olmalı.');
    this.volume = n;
    this.resource?.volume.setVolume(n / 100);
  }
  async playlist(url, limit, guild, payload, member, notify) {
    let tracks;
    try {
      tracks = await this.catalog.getPlaylist(url, limit, AbortSignal.timeout(12000));
    } catch {
      check(false, 'YouTube listesi açılamadı. Herkese açık bir liste veya tek bir video seç.');
    }
    check(tracks.length, 'Listede çalınabilir video yok.');
    // Recheck the voice channel, permissions and free slots after the network request.
    return this.control(guild, 'add', payload, member, notify, tracks);
  }
  control(guild, action, payload, member, notify, batch) {
    const cfg = this.settings.music;
    check(cfg.enabled, 'Müzik sistemi kapalı.');
    if (action === 'list')
      return [
        'Çalan · ' + (this.current?.playingTitle || this.current?.title || 'Yok'),
        ...this.queue.slice(0, 15).map((t, i) => i + 1 + '. ' + t.title),
      ]
        .join('\n')
        .slice(0, 1900);
    if (member) {
      check(
        member.voice.channel && (!this.channel || this.channel.id === member.voice.channelId),
        'Botla aynı ses kanalında olmalısın.',
      );
      const dj = cfg.dj && member.roles.cache.has(cfg.dj);
      const allowed = ['add', 'test', 'search'].includes(action) ? cfg.everyoneAdd : !cfg.dj;
      check(allowed || dj || this.staff(member), 'Bu işlem için DJ veya yönetim rolü gerekiyor.');
    }
    if (['add', 'test', 'search'].includes(action)) {
      const channel = guild.channels.cache.get(
        member ? member.voice.channelId : payload.voice || cfg.voice || this.channel?.id,
      );
      check(
        channel?.type === ChannelType.GuildVoice && (!cfg.voice || cfg.voice === channel.id),
        'İzin verilen bir ses kanalı seç.',
      );
      check(!this.channel || channel.id === this.channel.id, 'Başka bir kanalda çalıyor. Önce durdur.');
      check(
        channel.permissionsFor(guild.members.me)?.has([P.ViewChannel, P.Connect, P.Speak]),
        'Botun ses kanalını görme, bağlanma veya konuşma izni eksik.',
      );
      check(this.volume > 0, 'Ses düzeyi %0. /ses yuzde:65 ile sesi aç ve tekrar dene.');
      check(action !== 'test' || !this.current, 'Ses testi için önce oynatmayı durdur.');
      const limit = cfg.maxQueue - this.queue.length - Number(!!this.current);
      check(limit > 0, 'Sıra dolu.');
      let item;
      if (action === 'test') item = { kind: 'test', title: 'Ses testi' };
      else if (payload.version && action === 'add') {
        const version = this.versions.get(payload.version);
        check(
          cfg.audius && version && version.expires > Date.now(),
          'Bu sürümün süresi doldu veya Audius kapalı.',
        );
        item = version.item;
      } else item = source(payload.query, cfg);
      if (action === 'search') {
        check(
          item.kind === 'youtube' && item.query,
          'YouTube araması için şarkı adı gir. Panelde YouTube açık olmalı.',
        );
        return this.catalog
          .search(item.query, AbortSignal.timeout(10000))
          .catch(() => check(false, 'YouTube araması yanıt vermedi. /cal ile video bağlantısı dene.'));
      }
      if (item.kind === 'playlist' && !batch)
        return this.playlist(item.input, limit, guild, payload, member, notify);
      const tracks = (batch || [item]).slice(0, limit).map((entry) => ({
        ...entry,
        id: randomUUID(),
        by: member?.displayName || 'Panel',
      }));
      const track = tracks[0];
      track.notify = notify;
      if (!this.conn) {
        const conn = this.api.joinVoiceChannel({
          channelId: channel.id,
          guildId: guild.id,
          adapterCreator: guild.voiceAdapterCreator,
          selfDeaf: true,
          selfMute: false,
        });
        this.conn = conn;
        this.channel = channel;
        conn.on('error', () => {
          if (this.conn === conn) {
            console.warn('[Müzik] discord connection failed', conn.state.status);
            this.fail('Discord ses bağlantısı kesildi. /sestest ile yeniden dene.', true);
          }
        });
        conn.on(voice.VoiceConnectionStatus.Disconnected, () => {
          this.api.entersState(conn, voice.VoiceConnectionStatus.Ready, 7000).catch(() => {
            if (this.conn === conn) this.fail('Ses kanalına yeniden bağlanılamadı.', true);
          });
        });
        if (conn.subscribe(this.player) === null) {
          this.stop();
          check(false, 'Oynatıcı ses kanalına bağlanamadı.');
        }
      }
      if (cfg.text || payload.text) this.report = guild.channels.cache.get(cfg.text || payload.text);
      this.lastError = '';
      const position = this.queue.length + 1;
      for (const entry of tracks) this.queue.enqueue(entry);
      const label = batch ? tracks.length + ' parça · ' + track.title : track.title;
      if (!this.current) {
        this.next(false);
        return 'Oynatma hazırlanıyor · ' + label;
      }
      const message = 'Sıraya alındı · ' + position + '. sırada · ' + label;
      notify?.(message);
      return message;
    }
    if (action === 'stop') {
      this.stop();
      this.lastError = '';
      return 'Sıra temizlendi, ses kanalından ayrıldım.';
    }
    if (action === 'volume') {
      this.setVolume(payload.volume);
      return 'Ses düzeyi %' + this.volume;
    }
    if (action === 'repeat') {
      check(['off', 'one', 'all'].includes(payload.repeat), 'Tekrar modu geçersiz.');
      this.repeat = payload.repeat;
      return 'Tekrar · ' + { off: 'Kapalı', one: 'Parça', all: 'Sıra' }[this.repeat];
    }
    check(this.current, 'Şu anda çalan bir parça yok.');
    if (action === 'pause') {
      check(this.player.pause(), 'Şu anda duraklatılamıyor.');
      return 'Duraklatıldı.';
    }
    if (action === 'resume') {
      check(this.player.unpause(), 'Müzik duraklatılmış değil.');
      return 'Çalma devam ediyor.';
    }
    if (action === 'skip') {
      if (this.phase) this.current.notify?.('Parça atlandı.');
      this.next(false);
      return 'Parça atlandı.';
    }
    if (action === 'shuffle') {
      this.queue.shuffle();
      return 'Sıra karıştırıldı.';
    }
    const n = this.queue.findIndex((t) => t.id === payload.id);
    check(n >= 0, 'Parça artık sırada değil.');
    if (action === 'remove') {
      this.queue.dequeue(this.queue[n]).notify?.('Parça sıradan çıkarıldı.');
      return 'Parça çıkarıldı.';
    }
    check(action === 'up' && n > 0, 'Parça taşınamadı.');
    this.queue.move(n, n - 1);
    return 'Sıra güncellendi.';
  }
  async handle(i) {
    check(
      !this.settings.music.text || this.settings.music.text === i.channelId,
      'Müzik komutlarını ayarlı müzik kanalında kullan.',
    );
    let action = actions[i.commandName];
    let version;
    let query = i.options?.getAttachment('dosya')?.url || i.options?.getString('sarki');
    if (i.isButton?.()) {
      const [, , name, value] = i.customId.split(':');
      if (name === 'pick') {
        action = 'add';
        query = video(value)?.input;
      } else if (name === 'version') {
        action = 'add';
        version = value;
      } else {
        check(
          ['pause', 'resume', 'skip', 'stop'].includes(name) && this.current && value === this.runId,
          'Bu düğme eski bir parçaya ait.',
        );
        action = name;
      }
    }
    if (i.commandName === 'ara') {
      const results = await this.control(i.guild, 'search', { query }, i.member);
      check(results.length, 'Şarkı bulunamadı.');
      const choices = results.map((t, index) => [
        'pick:' + new URL(t.input).searchParams.get('v'),
        index + 1 + '. Çal',
        ButtonStyle.Primary,
      ]);
      return i.editReply({
        content: results.map((t, index) => index + 1 + '. ' + t.title).join('\n'),
        allowedMentions: { parse: [] },
        components: buttons(choices),
      });
    }
    // Serialize edits so that a slow first reply can never overwrite a later error or start.
    let edits = Promise.resolve();
    const notify = (content, components = []) => {
      edits = edits
        .then(() => i.editReply({ content, components, allowedMentions: { parse: [] } }))
        .catch(() => console.warn('[Müzik] discord reply failed'));
    };
    const message = await this.control(
      i.guild,
      action,
      {
        query,
        version,
        volume: i.options?.getInteger('yuzde'),
        repeat: i.options?.getString('mod'),
        text: i.channelId,
      },
      i.member,
      notify,
    );
    if (action === 'add' || action === 'test') return edits;
    return i.editReply({ content: message, allowedMentions: { parse: [] } });
  }
}
module.exports = { Music, commands, source, decode };
