'use strict';
const voice = require('@discordjs/voice');
const { ChannelType, PermissionFlagsBits: P, SlashCommandBuilder } = require('discord.js');
const { randomUUID } = require('node:crypto');
const { check } = require('./settings');
const { source, decode } = require('./audio');

const commands = [
  new SlashCommandBuilder()
    .setName('cal')
    .setDescription('Şarkı adı, YouTube, SoundCloud veya Discord ses dosyası çal.')
    .addStringOption((o) =>
      o.setName('sarki').setDescription('Şarkı adı veya bağlantı').setMaxLength(2500),
    )
    .addAttachmentOption((o) =>
      o.setName('dosya').setDescription('MP3, WAV, OGG, FLAC, M4A, WebM veya Opus'),
    ),
  ...Object.entries({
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
  duraklat: 'pause',
  devam: 'resume',
  atla: 'skip',
  durdur: 'stop',
  sira: 'list',
  karistir: 'shuffle',
  ses: 'volume',
  tekrar: 'repeat',
};
const pick = (t) =>
  t && { title: t.playingTitle || t.title, by: t.by, id: t.id, kind: t.playingVia || t.kind };
class Music {
  constructor(settings, staff, activity, api = voice, openAudio = decode) {
    this.settings = settings;
    this.staff = staff;
    this.activity = activity;
    this.api = api;
    this.openAudio = openAudio;
    this.volume = settings.music.volume;
    this.queue = [];
    this.current = null;
    this.repeat = 'off';
    this.player = api.createAudioPlayer({
      behaviors: { noSubscriber: voice.NoSubscriberBehavior.Pause },
    });
    this.player.on(voice.AudioPlayerStatus.Idle, (old) => {
      if (this.current && old.resource === this.resource) this.next(true);
    });
    this.player.on('error', (e) => {
      if (this.current && this.resource === e.resource) this.fail('Ses akışı kesildi.');
    });
  }
  state() {
    return {
      current: pick(this.current),
      queue: this.queue.map(pick),
      volume: this.volume,
      repeat: this.repeat,
      voice: this.channel?.id || '',
      status: this.current ? this.player.state.status : 'idle',
      seconds: Math.floor((this.resource?.playbackDuration || 0) / 1000),
      error: this.lastError || '',
    };
  }
  tell(message, force = false) {
    this.activity('music', message);
    if (this.report && (force || this.settings.music.announce))
      this.report.send({ content: message, allowedMentions: { parse: [] } }).catch(() => {});
  }
  fail(message) {
    this.lastError = message;
    this.tell(message, true);
    this.next(false);
  }
  clearTrack() {
    clearTimeout(this.timer);
    this.current = null;
    this.waiting?.abort();
    this.resource = null;
    this.audio?.stop();
    this.audio = null;
    this.player.stop(true);
  }
  stop() {
    this.queue.length = 0;
    this.clearTrack();
    const conn = this.conn;
    this.conn = this.channel = this.report = null;
    this.repeat = 'off';
    if (conn && conn.state.status !== voice.VoiceConnectionStatus.Destroyed) conn.destroy();
  }
  next(finished) {
    const old = this.current;
    this.clearTrack();
    if (finished && old) {
      if (this.repeat === 'one') this.queue.unshift(old);
      if (this.repeat === 'all') this.queue.push(old);
    }
    const track = this.queue.shift();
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
    this.api
      .entersState(conn, voice.VoiceConnectionStatus.Ready, deadline(20000))
      .then(() => {
        if (!active()) return;
        this.audio = this.openAudio(
          track,
          (message) => {
            if (active()) this.fail(message);
          },
          this.settings.music,
        );
        this.resource = this.api.createAudioResource(this.audio.stream, {
          inputType: voice.StreamType.Raw,
          inlineVolume: true,
        });
        this.resource.volume.setVolume(this.volume / 100);
        this.player.play(this.resource);
        return this.api
          .entersState(this.player, voice.AudioPlayerStatus.Playing, deadline(65000))
          .then(() => {
            if (active()) {
              this.lastError = '';
              const provider = track.playingVia === 'soundcloud' ? 'SoundCloud · ' : '';
              this.tell('Şimdi çalıyor · ' + provider + (track.playingTitle || track.title));
            }
          });
      })
      .catch(() => {
        if (!active()) return;
        if (conn.state.status !== voice.VoiceConnectionStatus.Ready) {
          this.lastError = 'Ses bağlantısı kurulamadı. Kanal izinlerini ve UDP erişimini kontrol et.';
          this.tell(this.lastError, true);
          this.stop();
        } else this.fail('Ses başlatılamadı. Kaynağı ve ses araçlarını kontrol et.');
      });
  }
  reconfigure(previous) {
    const cfg = this.settings.music;
    if (!cfg.enabled || (cfg.voice && this.channel && this.channel.id !== cfg.voice)) this.stop();
    if (cfg.volume !== previous.volume) this.setVolume(cfg.volume);
    const allowed = (t) =>
      t.kind === 'file' ? cfg.attachments : !!cfg[t.kind] && (!t.playingVia || !!cfg[t.playingVia]);
    this.queue = this.queue.filter(allowed);
    if (this.current && !allowed(this.current)) this.next(false);
    else if (
      previous.soundcloud &&
      !cfg.soundcloud &&
      this.current?.kind === 'youtube' &&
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
  control(guild, action, payload, member) {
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
      const allowed = action === 'add' ? cfg.everyoneAdd : !cfg.dj;
      check(allowed || dj || this.staff(member), 'Bu işlem için DJ veya yönetim rolü gerekiyor.');
    }
    if (action === 'add') {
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
      check(this.queue.length + Number(!!this.current) < cfg.maxQueue, 'Sıra dolu.');
      const track = {
        ...source(payload.query, cfg),
        id: randomUUID(),
        by: member?.displayName || 'Panel',
      };
      if (!this.conn) {
        const conn = this.api.joinVoiceChannel({
          channelId: channel.id,
          guildId: guild.id,
          adapterCreator: guild.voiceAdapterCreator,
          selfDeaf: true,
        });
        this.conn = conn;
        this.channel = channel;
        conn.on('error', () => {
          if (this.conn === conn) {
            this.lastError = 'Ses bağlantısı kesildi.';
            this.tell(this.lastError, true);
            this.stop();
          }
        });
        conn.on(voice.VoiceConnectionStatus.Disconnected, () => {
          this.api.entersState(conn, voice.VoiceConnectionStatus.Ready, 7000).catch(() => {
            if (this.conn === conn) this.stop();
          });
        });
        conn.subscribe(this.player);
      }
      this.report = guild.channels.cache.get(cfg.text || payload.text);
      this.lastError = '';
      this.queue.push(track);
      if (!this.current) this.next(false);
      return 'Sıraya alındı · ' + track.title;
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
      this.next(false);
      return 'Parça atlandı.';
    }
    if (action === 'shuffle') {
      for (let i = this.queue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
      }
      return 'Sıra karıştırıldı.';
    }
    const n = this.queue.findIndex((t) => t.id === payload.id);
    check(n >= 0, 'Parça artık sırada değil.');
    if (action === 'remove') {
      this.queue.splice(n, 1);
      return 'Parça çıkarıldı.';
    }
    check(action === 'up' && n > 0, 'Parça taşınamadı.');
    [this.queue[n - 1], this.queue[n]] = [this.queue[n], this.queue[n - 1]];
    return 'Sıra güncellendi.';
  }
  async handle(i) {
    check(
      !this.settings.music.text || this.settings.music.text === i.channelId,
      'Müzik komutlarını ayarlı müzik kanalında kullan.',
    );
    const message = this.control(
      i.guild,
      actions[i.commandName],
      {
        query: i.options.getAttachment('dosya')?.url || i.options.getString('sarki'),
        volume: i.options.getInteger('yuzde'),
        repeat: i.options.getString('mod'),
        text: i.channelId,
      },
      i.member,
    );
    await i.editReply({ content: message, allowedMentions: { parse: [] } });
  }
}
module.exports = { Music, commands, source, decode };
