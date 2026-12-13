'use strict';
const { randomBytes, createHash, timingSafeEqual } = require('node:crypto');
const { MessageFlags } = require('discord.js');
const digest = (s) => createHash('sha256').update(s).digest();

// Kod ve oturumlar yalnızca süreç belleğinde tutulur.
function panelAccess(guildId, env = process.env, now = Date.now) {
  const pending = new Map();
  const site = URL.parse(env.RENDER_EXTERNAL_URL || '');
  const link = site?.protocol === 'https:' ? '<' + site.origin + '>' : 'Botun web adresi';
  return {
    async issue(i) {
      const flags = MessageFlags.Ephemeral;
      if (i.guild?.id !== guildId) return;
      await i.deferReply({ flags });
      let allowed = i.user.id === i.guild.ownerId;
      if (!allowed) {
        const app = i.client.application;
        const owner = app.owner || (await app.fetch()).owner;
        allowed = i.user.id === (owner?.ownerId || owner?.id);
      }
      if (!allowed) return i.editReply('Panel kodunu yalnızca sunucu sahibi veya bot sahibi alabilir.');
      const code = randomBytes(8).toString('hex').toUpperCase();
      pending.set(i.user.id, { hash: digest(code), until: now() + 300000 });
      return i.editReply({
        content:
          link +
          '\nTek kullanımlık giriş kodun → `' +
          code +
          '`\n5 dakika içinde kullan. Bu kodu kimseyle paylaşma.',
        allowedMentions: { parse: [] },
      });
    },
    consume(value) {
      if (typeof value !== 'string' || !/^[0-9a-f]{16}$/i.test(value.trim())) return null;
      const hash = digest(value.trim().toUpperCase());
      for (const [user, item] of pending) {
        if (now() >= item.until) pending.delete(user);
        else if (timingSafeEqual(hash, item.hash)) {
          pending.delete(user);
          return user;
        }
      }
      return null;
    },
  };
}
module.exports = { panelAccess };
