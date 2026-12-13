'use strict';
const { z } = require('zod');
const { ChannelType: T } = require('discord.js');
const id = z.string().regex(/^\d{17,20}$/);
const optional = id.or(z.literal(''));
const ids = z.array(id).max(20);
const word = (n) => z.string().trim().min(1).max(n);
const bool = z.boolean();
const number = (low, high) => z.number().int().min(low).max(high);
const handle = z.string().regex(/^[\p{L}\p{N}_.-]{1,50}$/u);
const schemas = {
  music: z.strictObject({
    enabled: bool,
    dj: optional,
    text: optional,
    voice: optional,
    volume: number(0, 150),
    maxQueue: number(1, 100),
    idle: number(10, 1800),
    everyoneAdd: bool,
    youtube: bool,
    soundcloud: bool,
    audius: bool,
    attachments: bool,
    announce: bool,
  }),
  tickets: z.strictObject({
    enabled: bool,
    panel: optional,
    category: optional,
    support: optional,
    log: optional,
    title: word(200),
    description: word(2000),
    button: word(70),
    welcome: word(1500),
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    style: z.enum(['Primary', 'Secondary', 'Success', 'Danger']),
    prefix: z.string().regex(/^[a-z0-9-]{1,24}$/),
    subjects: z.array(word(70)).min(1).max(5),
    maxOpen: number(1, 5),
    ownerClose: bool,
    transcript: bool,
    ping: bool,
  }),
  general: z.strictObject({
    staff: ids,
    guardRoles: ids,
    guard: bool,
    kick: bool,
    log: optional,
    tag: z.string().trim().min(1).max(8),
    ranksEnabled: bool,
    meetingsEnabled: bool,
  }),
  social: z.strictObject({
    enabled: bool,
    channel: optional,
    youtube: handle.or(z.literal('')),
    tiktok: z.array(handle).max(10),
    minutes: number(2, 120),
  }),
};
function check(condition, message) {
  if (!condition) throw Object.assign(Error(message), { public: true });
}
function configure(initial, saved) {
  const defaults = {
    general: {
      ...initial.general,
      guard: true,
      kick: true,
      tag: 'BRTH',
      ranksEnabled: true,
      meetingsEnabled: true,
    },
    social: { ...initial.social, enabled: true, minutes: 3 },
    music: {
      enabled: true,
      dj: '',
      text: '',
      voice: '',
      volume: 65,
      maxQueue: 25,
      idle: 120,
      everyoneAdd: true,
      youtube: true,
      soundcloud: saved?.music?.youtube ?? true,
      audius: saved?.music?.soundcloud ?? saved?.music?.youtube ?? true,
      attachments: true,
      announce: true,
    },
    tickets: {
      enabled: true,
      panel: '',
      category: '',
      support: '',
      log: '',
      title: 'Baratheon Destek',
      description: 'Ekibimize ulaşmak için aşağıdan konunu seç. Sana özel bir kanal açılacak.',
      button: 'Destek al',
      welcome: 'Merhaba {uye}, {konu} talebini aldık. Ekibimiz kısa sürede burada olacak.',
      color: '#eeb762',
      style: 'Primary',
      prefix: 'destek',
      subjects: ['Genel destek', 'Şikâyet', 'Başvuru'],
      maxOpen: 1,
      ownerClose: true,
      transcript: false,
      ping: false,
    },
  };
  for (const k of Object.keys(defaults))
    defaults[k] = schemas[k].parse({ ...defaults[k], ...saved?.[k] });
  return defaults;
}
function validate(guild, section, raw, old = {}) {
  check(Object.hasOwn(schemas, section), 'Ayar grubu geçersiz.');
  const result = schemas[section].safeParse(raw);
  check(
    result.success,
    'Ayarlar geçersiz. Alanı kontrol et → ' + (result.error?.issues[0].path.join('.') || section),
  );
  const value = result.data;
  for (const field of ['staff', 'guardRoles', 'support', 'dj']) {
    const roles = value[field];
    if (roles)
      for (const role of [roles].flat()) {
        check(
          role !== guild.id && (guild.roles.cache.has(role) || [old[field]].flat().includes(role)),
          'Geçerli bir rol seç. @everyone kullanılamaz.',
        );
      }
  }
  for (const field of ['panel', 'log', 'category', 'voice', 'channel', 'text']) {
    if (!value[field]) continue;
    const type = field === 'category' ? T.GuildCategory : field === 'voice' ? T.GuildVoice : T.GuildText;
    const channel = guild.channels.cache.get(value[field]);
    check(
      channel?.type === type || (!channel && old[field] === value[field]),
      'Sunucudan geçerli bir kanal seç.',
    );
  }
  if (section === 'tickets') {
    check(!value.ping || value.support, 'Etiketleme için destek rolü seç.');
    check(!value.transcript || value.log, 'Döküm için özel bir kayıt kanalı seç.');
    check(!value.log || value.log !== value.panel, 'Kayıt ve panel kanalları farklı olmalı.');
    check(new Set(value.subjects).size === value.subjects.length, 'Konu adları benzersiz olmalı.');
    if (value.log)
      check(
        guild.channels.cache.get(value.log)?.permissionsFor(guild.id)?.has('ViewChannel') === false,
        'Kayıt kanalı @everyone erişimine kapalı olmalı.',
      );
  }
  if (section === 'music')
    check(
      !value.enabled || value.youtube || value.soundcloud || value.audius || value.attachments,
      'En az bir müzik kaynağı seç.',
    );
  return value;
}
module.exports = { check, configure, validate, id };
