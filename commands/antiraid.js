"use strict";

const { PermissionFlagsBits } = (() => {
  try {
    return require("discord.js");
  } catch {
    return { PermissionFlagsBits: { ModerateMembers: 1n << 40n } };
  }
})();

const { logAction } = require("../lib/logAction");

/**
 * Factory — returns the /antiraid command object.
 * @param {object} ctx
 */
module.exports = function createAntiraidCommand(ctx, AegisLog, lockdown) {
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
    if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
      return interaction.reply({ content: "You need the Moderate Members permission to use this command.", ephemeral: true });
    }

    const guild = interaction.guild;
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand();

    if (sub !== "lockdown") {
      return interaction.reply({ content: "Unknown subcommand.", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

		try {
			const result = await lockdown(guild);
			if (result.failures.length) {
				await logAction(ctx, AegisLog, guildId, {
					module: "raid", action: result.active ? "lockdown_failed" : "restore_failed", targetUserId: null,
					reason: result.failures.join("; ").slice(0, 1024),
				});
				return interaction.editReply(`Lockdown change incomplete: ${result.failures.join("; ").slice(0, 1200)}. Recovery state is saved. Use \`/antiraid lockdown\` to retry restoration.`);
			}
			await logAction(ctx, AegisLog, guildId, {
				module: "raid", action: result.active ? "lockdown_on" : "lockdown_off", targetUserId: null,
				reason: `${result.active ? "Manual lockdown" : "Lockdown lifted"} by ${interaction.user.tag}`,
			});
			return interaction.editReply(result.active
				? "**Lockdown activated.** @everyone Send Messages denied in text channels; verification is at least HIGH. Existing role/member overrides still apply. Use `/antiraid lockdown` to lift."
				: "**Lockdown lifted.** Previous @everyone Send Messages settings and verification level restored.");
		} catch (err) {
			ctx.logger.error(`[Aegis] Lockdown change failed in guild ${guildId}`, err);
			return interaction.editReply(`Lockdown change failed: ${err.message}`);
		}
  }

  return { data, execute };
};
