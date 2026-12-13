'use strict';
const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType: T,
  OverwriteType: O,
  PermissionFlagsBits: P,
  MessageFlags,
} = require('discord.js');
const { check } = require('./settings');
const commands = [
  new SlashCommandBuilder().setName('ticket').setDescription('Destek talebi açmak için konu seç.'),
  new SlashCommandBuilder()
    .setName('ticket-panel')
    .setDescription('Kayıtlı destek mesajını yayımla veya güncelle.'),
  new SlashCommandBuilder().setName('ticket-kapat').setDescription('Bulunduğun destek kanalını kapat.'),
];
const row = (...buttons) => new ActionRowBuilder().addComponents(...buttons);
const button = (id, label, style) =>
  new ButtonBuilder()
    .setCustomId('brth:' + id)
    .setLabel(label)
    .setStyle(ButtonStyle[style]);
const restricted = { parse: [] };
function card(c) {
  const embed = new EmbedBuilder().setTitle(c.title).setDescription(c.description).setColor(c.color);
  return {
    embeds: [embed],
    components: [
      row(
        ...c.subjects.map((s, i) =>
          button(
            'open:' + i,
            c.subjects.length === 1 ? c.button : (c.button + ' · ' + s).slice(0, 80),
            c.style,
          ),
        ),
      ),
    ],
    allowedMentions: restricted,
  };
}
class Tickets {
  constructor({ db, settings, save, staff, activity, mark }) {
    this.db = db;
    this.settings = settings;
    this.save = save;
    this.staff = staff;
    this.mark = mark;
    this.activity = activity;
    this.busy = new Set();
    this.opened = db._tickets ||= {};
    this.history = db._closed ||= [];
  }
  get config() {
    return this.settings.tickets;
  }
  live() {
    return Object.values(this.opened).sort((a, b) => b.time - a.time);
  }
  async lock(key, action) {
    check(!this.busy.has(key), 'İşlem zaten sürüyor.');
    this.busy.add(key);
    try {
      return await action();
    } finally {
      this.busy.delete(key);
    }
  }
  async publish(guild) {
    return this.lock('publish', async () => {
      const c = this.config;
      check(c.enabled, 'Önce ticket sistemini aç.');
      const channel = guild.channels.cache.get(c.panel);
      check(channel?.type === T.GuildText, 'Önce panelin gönderileceği yazı kanalını seç.');
      const old = this.db._ticketPanel;
      const data = card(c);
      let message;
      if (old?.channel === channel.id) {
        try {
          message = await channel.messages.fetch(old.id);
        } catch (err) {
          if (err.code !== 10008) throw err;
        }
      }
      if (message) await message.edit(data);
      else message = await channel.send(data);
      this.db._ticketPanel = { channel: channel.id, id: message.id };
      await this.save();
      if (old && old.channel !== channel.id) {
        const prior = guild.channels.cache.get(old.channel);
        await prior?.messages.edit(old.id, { components: [] }).catch(() => {});
      }
      this.activity('tickets', 'Destek paneli güncellendi · #' + channel.name);
      return 'Destek paneli hazır · #' + channel.name;
    });
  }
  async create(guild, member, index) {
    return this.lock('owner:' + member.id, async () => {
      const c = this.config;
      check(c.enabled, 'Yeni talepler kapalı.');
      check(c.subjects[index], 'Konu artık mevcut değil. /ticket ile tekrar dene.');
      const support = guild.roles.cache.get(c.support);
      check(!c.support || (support && support.id !== guild.id), 'Destek rolü artık geçerli değil.');
      check(
        !c.category || guild.channels.cache.get(c.category)?.type === T.GuildCategory,
        'Ticket kategorisi bulunamadı.',
      );
      check(
        this.live().filter((t) => t.owner === member.id).length < c.maxOpen,
        'Açık talep sınırına ulaştın.',
      );
      const number = (this.db._ticketNumber = (this.db._ticketNumber || 0) + 1);
      const subject = c.subjects[index];
      const access = [P.ViewChannel, P.ReadMessageHistory, P.SendMessages, P.AttachFiles, P.EmbedLinks];
      const channel = await guild.channels.create({
        type: T.GuildText,
        name: c.prefix + '-' + String(number).padStart(4, '0'),
        parent: c.category || null,
        topic: 'Baratheon • #' + number + ' • ' + member.id + ' • ' + subject,
        permissionOverwrites: [
          { type: O.Role, id: guild.id, deny: [P.ViewChannel] },
          { type: O.Member, id: guild.members.me.id, allow: [...access, P.ManageChannels] },
          { type: O.Member, id: member.id, allow: access },
          ...(support ? [{ type: O.Role, id: support.id, allow: access }] : []),
        ],
        reason: 'Baratheon destek talebi #' + number,
      });
      this.mark('create:' + channel.id);
      const ticket = {
        id: channel.id,
        owner: member.id,
        name: member.displayName,
        number,
        subject,
        time: Date.now(),
        assigned: '',
        role: c.support,
      };
      this.opened[channel.id] = ticket;
      await this.save();
      const greeting = c.welcome
        .replaceAll('{uye}', '<@' + member.id + '>')
        .replaceAll('{konu}', () => subject)
        .replaceAll('{no}', String(number));
      await channel
        .send({
          content: '<@' + member.id + '>' + (c.ping && support ? ' <@&' + support.id + '>' : ''),
          allowedMentions: { users: [member.id], roles: c.ping && support ? [support.id] : [] },
          embeds: [
            new EmbedBuilder()
              .setColor(c.color)
              .setTitle('#' + number + ' · ' + subject)
              .setDescription(greeting),
          ],
          components: [row(button('claim', 'Üstlen', 'Secondary'), button('close', 'Kapat', 'Danger'))],
        })
        .catch(() => this.activity('tickets', 'Karşılama gönderilemedi · #' + number));
      this.activity('tickets', 'Talep açıldı · #' + number + ' · ' + member.displayName);
      return 'Destek kanalın hazır → <#' + channel.id + '>';
    });
  }
  access(ticket, member, closing = false) {
    check(ticket, 'Bu kanal açık bir ticket değil.');
    if (!member) return; // Kimliği doğrulanmış panel
    check(
      member.permissions.has(P.Administrator) ||
        member.roles.cache.has(ticket.role) ||
        (closing && this.config.ownerClose && member.id === ticket.owner),
      'Bu talep üzerinde işlem yetkin yok.',
    );
  }
  async manage(guild, id, action, member, body = {}) {
    return this.lock('channel:' + id, async () => {
      const t = this.opened[id];
      const closing = action === 'close';
      this.access(t, member, closing);
      const actor = member?.displayName || 'Yönetim paneli';
      const channel = guild.channels.cache.get(id);
      check(channel?.type === T.GuildText, 'Ticket kanalı bulunamadı.');
      if (action === 'reply') {
        check(
          typeof body.text === 'string' && body.text.trim() && body.text.length <= 1800,
          '1–1800 karakterlik bir yanıt gir.',
        );
        await channel.send({
          content: '**Destek ekibi**\n' + body.text.trim(),
          allowedMentions: restricted,
        });
        this.activity('tickets', 'Yanıt gönderildi · #' + t.number);
        return 'Yanıt gönderildi.';
      }
      if (action === 'claim') {
        check(!t.assigned, 'Talebi zaten biri üstlenmiş.');
        await channel.send({ content: 'Talebi üstlenen · ' + actor, allowedMentions: restricted });
        t.assigned = actor;
        await this.save();
        this.activity('tickets', '#' + t.number + ' üstlenildi · ' + actor);
        return 'Talebi üstlendin.';
      }
      check(closing, 'Geçersiz işlem.');
      const c = this.config;
      if (c.log || c.transcript) {
        const log = guild.channels.cache.get(c.log);
        check(
          log?.type === T.GuildText &&
            !this.opened[log.id] &&
            log.permissionsFor(guild.id)?.has(P.ViewChannel) === false,
          'Özel bir kayıt kanalı seç. Ticket açık bırakıldı.',
        );
        const files = [];
        if (c.transcript) {
          check(
            channel.permissionsFor(guild.members.me)?.has(P.ReadMessageHistory),
            'Mesaj geçmişi izni eksik. Ticket açık bırakıldı.',
          );
          const entries = await channel.messages.fetch({ limit: 100 });
          const lines = [...entries.values()]
            .reverse()
            .map((m) =>
              [
                new Date(m.createdTimestamp).toISOString(),
                m.author.tag + ' (' + m.author.id + ')',
                m.cleanContent || m.content,
                ...m.embeds.map((e) => e.description),
                ...m.attachments.map((a) => '[Dosya] ' + a.name),
              ]
                .filter(Boolean)
                .join(' · '),
            );
          files.push({
            attachment: Buffer.from('En son 100 mesaj\n\n' + lines.join('\n\n')),
            name: 'destek-' + t.number + '.txt',
          });
        }
        await log.send({
          content:
            'Kapatma talebi #' +
            t.number +
            ' · ' +
            t.subject +
            '\nÜye <@' +
            t.owner +
            '> · Kapatan ' +
            actor,
          files,
          allowedMentions: restricted,
        });
      }
      this.mark('delete:' + channel.id);
      await channel.delete('Destek kapatıldı · ' + actor);
      delete this.opened[id];
      this.history.unshift({ ...t, closedAt: Date.now(), closedBy: actor });
      this.history.splice(100);
      await this.save();
      this.activity('tickets', 'Talep kapatıldı · #' + t.number);
      return 'Talep kapatıldı.';
    });
  }
  async handle(i) {
    const key = i.customId?.split(':') || [];
    const action = key[1];
    if (i.commandName === 'ticket') {
      check(this.config.enabled, 'Yeni talepler kapalı.');
      return i.editReply(card(this.config));
    }
    if (i.commandName === 'ticket-panel') {
      check(this.staff(i.member), 'Yönetim yetkisi gerekiyor.');
      return i.editReply(await this.publish(i.guild));
    }
    if (action === 'open') {
      check(
        i.message.flags.has(MessageFlags.Ephemeral) || this.db._ticketPanel?.id === i.message.id,
        'Bu panel artık geçerli değil. /ticket komutunu kullan.',
      );
      return i.editReply(await this.create(i.guild, i.member, Number(key[2])));
    }
    if (action === 'close' || i.commandName === 'ticket-kapat') {
      this.access(this.opened[i.channelId], i.member, true);
      return i.editReply({
        content:
          'Kanal silinecek. ' +
          (this.config.transcript
            ? 'Son 100 mesaj kayıt kanalına gönderilecek.'
            : 'Mesaj dökümü kapalı.'),
        components: [row(button('confirm', 'Kapat ve sil', 'Danger'))],
      });
    }
    if (action === 'claim' || action === 'confirm') {
      const result = await this.manage(
        i.guild,
        i.channelId,
        action === 'confirm' ? 'close' : 'claim',
        i.member,
      );
      return i.editReply(result).catch(() => {});
    }
  }
}
module.exports = { commands, Tickets, card };
