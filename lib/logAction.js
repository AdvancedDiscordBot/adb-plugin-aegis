"use strict";

const { EmbedBuilder } = (() => {
  try {
    return require("discord.js");
  } catch {
    // discord.js is a peer dep — not available in test harness; provide stub
    return { EmbedBuilder: null };
  }
})();

/**
 * Log a moderation action to the database and, if configured, post an embed
 * to the guild's log channel.
 *
 * @param {object} ctx        - ADB plugin context
 * @param {object} AegisLog   - mongoose model for Aegis logs (may be null in lockdown path)
 * @param {string} guildId
 * @param {object} opts
 * @param {string} opts.module        - "raid" | "spam" | "link" | "alt"
 * @param {string} opts.action        - action taken
 * @param {string|null} opts.targetUserId
 * @param {string} opts.reason
 */
async function logAction(ctx, AegisLog, guildId, { module, action, targetUserId, reason }) {
  // Persist to DB
  if (AegisLog) {
    try {
      await AegisLog.create({
        guildId,
        module,
        action,
        targetUserId: targetUserId || null,
        userId: targetUserId || null,
        reason: reason || "",
      });
    } catch (err) {
      ctx.logger.error("[Aegis] Failed to save log entry", err);
    }
  }

  // Post to log channel if configured
  try {
    const { getGuildConfig } = require("./getConfig");
    const config = await getGuildConfig(ctx, guildId);
    if (!config.log_channel_id) return;

    const guild = ctx.client.guilds?.cache?.get(guildId);
    if (!guild) return;

    const channel = guild.channels?.cache?.get(config.log_channel_id);
    if (!channel?.isTextBased()) return;

    const moduleColors = {
      raid: 0xff4444,
      spam: 0xff8800,
      link: 0xffcc00,
      alt: 0x8844ff,
    };

    if (EmbedBuilder) {
      const embed = new EmbedBuilder()
        .setColor(moduleColors[module] || 0x888888)
        .setTitle(`[Aegis] ${module.toUpperCase()} — ${action}`)
        .addFields(
          { name: "Guild", value: guildId, inline: true },
          { name: "Module", value: module, inline: true },
          { name: "Action", value: action, inline: true },
          { name: "Target", value: targetUserId ? `<@${targetUserId}>` : "N/A", inline: true },
          { name: "Reason", value: reason || "N/A", inline: false }
        )
        .setTimestamp();
      await channel.send({ embeds: [embed] }).catch(() => {});
    } else {
      // Fallback plain text (e.g., if EmbedBuilder stub)
      await channel
        .send(`**[Aegis] ${module.toUpperCase()} | ${action}** — ${reason} (${targetUserId ? `<@${targetUserId}>` : "N/A"})`)
        .catch(() => {});
    }
  } catch (err) {
    ctx.logger.error("[Aegis] Failed to post log embed", err);
  }
}

module.exports = { logAction };
