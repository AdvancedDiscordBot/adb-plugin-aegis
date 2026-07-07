"use strict";

const { PermissionFlagsBits } = (() => {
  try {
    return require("discord.js");
  } catch {
    return { PermissionFlagsBits: { ModerateMembers: 1n << 40n } };
  }
})();

const { getGuildConfig, setGuildConfig } = require("../lib/getConfig");
const { logAction } = require("../lib/logAction");

/**
 * Factory — returns the /antiraid command object.
 * @param {object} ctx
 */
module.exports = function createAntiraidCommand(ctx) {
  const data = {
    name: "antiraid",
    description: "Manually toggle raid lockdown for this server",
    defaultMemberPermissions: String(PermissionFlagsBits.ModerateMembers),
    options: [
      {
        name: "lockdown",
        type: 1, // SUB_COMMAND
        description: "Toggle server lockdown on or off",
      },
    ],
  };

  async function execute(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
      return interaction.reply({ content: "You need the Moderate Members permission to use this command.", ephemeral: true });
    }

    const guild = interaction.guild;
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand();

    if (sub !== "lockdown") {
      return interaction.reply({ content: "Unknown subcommand.", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    const config = await getGuildConfig(ctx, guildId);

    if (!config.raid_lockdown_active) {
      // --- Activate lockdown ---
      try {
        await guild.setVerificationLevel(3); // HIGH
      } catch (err) {
        ctx.logger.warn("[Aegis] Could not set verification level", err);
      }

      const textChannels = guild.channels.cache.filter(
        (c) => c.isTextBased?.() && typeof c.permissionOverwrites?.edit === "function"
      );
      for (const [, channel] of textChannels) {
        await channel.permissionOverwrites
          .edit(guild.roles.everyone, { SendMessages: false })
          .catch(() => {});
      }

      await setGuildConfig(ctx, guildId, { raid_lockdown_active: true });
      await logAction(ctx, null, guildId, {
        module: "raid",
        action: "lockdown_on",
        targetUserId: null,
        reason: `Manual lockdown by ${interaction.user.tag}`,
      });

      if (config.log_channel_id) {
        const logCh = guild.channels.cache.get(config.log_channel_id);
        if (logCh?.isTextBased?.()) {
          await logCh
            .send(`🔒 **[Aegis] Manual lockdown activated** by ${interaction.user}. Use \`/antiraid lockdown\` to lift.`)
            .catch(() => {});
        }
      }

      ctx.logger.warn(`[Aegis] Manual lockdown activated in guild ${guildId} by ${interaction.user.tag}`);
      return interaction.editReply("🔒 **Lockdown activated.** All text channels locked, verification level set to HIGH.");
    } else {
      // --- Lift lockdown ---
      try {
        await guild.setVerificationLevel(2); // MEDIUM
      } catch (err) {
        ctx.logger.warn("[Aegis] Could not reset verification level", err);
      }

      const textChannels = guild.channels.cache.filter(
        (c) => c.isTextBased?.() && typeof c.permissionOverwrites?.edit === "function"
      );
      for (const [, channel] of textChannels) {
        await channel.permissionOverwrites
          .edit(guild.roles.everyone, { SendMessages: null }) // inherit
          .catch(() => {});
      }

      await setGuildConfig(ctx, guildId, { raid_lockdown_active: false });
      await logAction(ctx, null, guildId, {
        module: "raid",
        action: "lockdown_off",
        targetUserId: null,
        reason: `Lockdown lifted by ${interaction.user.tag}`,
      });

      if (config.log_channel_id) {
        const logCh = guild.channels.cache.get(config.log_channel_id);
        if (logCh?.isTextBased?.()) {
          await logCh
            .send(`🔓 **[Aegis] Lockdown lifted** by ${interaction.user}.`)
            .catch(() => {});
        }
      }

      ctx.logger.info(`[Aegis] Lockdown lifted in guild ${guildId} by ${interaction.user.tag}`);
      return interaction.editReply("🔓 **Lockdown lifted.** Text channels unlocked, verification level restored to MEDIUM.");
    }
  }

  return { data, execute };
};
