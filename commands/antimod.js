"use strict";

const { PermissionFlagsBits } = (() => {
  try {
    return require("discord.js");
  } catch {
    return { PermissionFlagsBits: { Administrator: 8n } };
  }
})();

const { getGuildConfig, setGuildConfig } = require("../lib/getConfig");

/**
 * Factory — returns the /antimod command object.
 * @param {object} ctx
 * @param {object} AegisLog  - mongoose model
 * @param {object} Whitelist - mongoose model
 */
module.exports = function createAntimodCommand(ctx, AegisLog, Whitelist) {
  const data = {
    name: "antimod",
    description: "Configure Aegis automated moderation modules",
    defaultMemberPermissions: String(PermissionFlagsBits.Administrator),
    options: [
      {
        name: "setup",
        type: 1, // SUB_COMMAND
        description: "Show Aegis setup overview",
      },
      {
        name: "status",
        type: 1,
        description: "Show all module states and key settings",
      },
      {
        name: "log",
        type: 1,
        description: "Set the log channel for Aegis events",
        options: [
          {
            name: "channel",
            type: 7, // CHANNEL
            description: "Channel to send logs to",
            required: true,
          },
        ],
      },
      {
        name: "raid",
        type: 2, // SUB_COMMAND_GROUP
        description: "Anti-raid module settings",
        options: [
          { name: "on", type: 1, description: "Enable anti-raid" },
          { name: "off", type: 1, description: "Disable anti-raid" },
          {
            name: "threshold",
            type: 1,
            description: "Set join threshold for raid detection",
            options: [
              { name: "joins", type: 4, required: true, description: "Number of joins to trigger lockdown" },
              { name: "seconds", type: 4, required: true, description: "Time window in seconds" },
            ],
          },
        ],
      },
      {
        name: "spam",
        type: 2,
        description: "Anti-spam module settings",
        options: [
          { name: "on", type: 1, description: "Enable anti-spam" },
          { name: "off", type: 1, description: "Disable anti-spam" },
          {
            name: "action",
            type: 1,
            description: "Set action taken on spammers",
            options: [
              {
                name: "type",
                type: 3, // STRING
                required: true,
                description: "Action to take",
                choices: [
                  { name: "warn", value: "warn" },
                  { name: "mute (10 min timeout)", value: "mute" },
                  { name: "kick", value: "kick" },
                  { name: "ban", value: "ban" },
                ],
              },
            ],
          },
        ],
      },
      {
        name: "link",
        type: 2,
        description: "Anti-link module settings",
        options: [
          { name: "on", type: 1, description: "Enable anti-link" },
          { name: "off", type: 1, description: "Disable anti-link" },
          {
            name: "whitelist",
            type: 1,
            description: "Add a domain to the link whitelist",
            options: [
              {
                name: "domain",
                type: 3,
                required: true,
                description: "Domain to allow (e.g. example.com)",
              },
            ],
          },
        ],
      },
      {
        name: "alt",
        type: 2,
        description: "Anti-alt (new account) module settings",
        options: [
          { name: "on", type: 1, description: "Enable anti-alt" },
          { name: "off", type: 1, description: "Disable anti-alt" },
          {
            name: "age",
            type: 1,
            description: "Set minimum account age in days",
            options: [
              { name: "days", type: 4, required: true, description: "Minimum account age in days" },
            ],
          },
        ],
      },
    ],
  };

  async function execute(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({ content: "You need Administrator permission to use this command.", ephemeral: true });
    }

    const guildId = interaction.guildId;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    // Top-level subcommands (no group)
    if (!group) {
      if (sub === "setup") {
        return interaction.reply({
          content:
            "**Aegis Setup**\n\nUse the following commands to configure each module:\n" +
            "• `/antimod raid on` — enable raid detection\n" +
            "• `/antimod spam on` — enable spam detection\n" +
            "• `/antimod link on` — enable link filtering\n" +
            "• `/antimod alt on` — enable new-account blocking\n" +
            "• `/antimod log #channel` — set the log channel\n\n" +
            "All modules are **off by default**. Use `/antimod status` to see current settings.",
          ephemeral: true,
        });
      }

      if (sub === "status") {
        const config = await getGuildConfig(ctx, guildId);
        const bool = (v) => (v ? "✅ ON" : "❌ OFF");
        return interaction.reply({
          content:
            `**Aegis Status** for ${interaction.guild?.name ?? guildId}\n\n` +
            `**Anti-Raid:** ${bool(config.raid_enabled)} | Threshold: ${config.raid_joins} joins / ${config.raid_seconds}s | Lockdown: ${config.raid_lockdown_active ? "ACTIVE" : "inactive"}\n` +
            `**Anti-Spam:** ${bool(config.spam_enabled)} | Threshold: ${config.spam_messages} msgs / ${config.spam_seconds}s | Action: ${config.spam_action}\n` +
            `**Anti-Link:** ${bool(config.link_enabled)} | Block invites: ${bool(config.link_block_invites)}\n` +
            `**Anti-Alt:** ${bool(config.alt_enabled)} | Min age: ${config.alt_min_age_days}d | Action: ${config.alt_action}\n` +
            `**Log channel:** ${config.log_channel_id ? `<#${config.log_channel_id}>` : "not set"}`,
          ephemeral: true,
        });
      }

      if (sub === "log") {
        const channel = interaction.options.getChannel("channel");
        await setGuildConfig(ctx, guildId, { log_channel_id: channel.id });
        return interaction.reply({ content: `Log channel set to <#${channel.id}>.`, ephemeral: true });
      }
    }

    // Grouped subcommands
    if (group === "raid") {
      if (sub === "on") {
        await setGuildConfig(ctx, guildId, { raid_enabled: true });
        return interaction.reply({ content: "Anti-raid **enabled**.", ephemeral: true });
      }
      if (sub === "off") {
        await setGuildConfig(ctx, guildId, { raid_enabled: false });
        return interaction.reply({ content: "Anti-raid **disabled**.", ephemeral: true });
      }
      if (sub === "threshold") {
        const joins = interaction.options.getInteger("joins");
        const seconds = interaction.options.getInteger("seconds");
        await setGuildConfig(ctx, guildId, { raid_joins: joins, raid_seconds: seconds });
        return interaction.reply({ content: `Raid threshold set: **${joins} joins** in **${seconds}s**.`, ephemeral: true });
      }
    }

    if (group === "spam") {
      if (sub === "on") {
        await setGuildConfig(ctx, guildId, { spam_enabled: true });
        return interaction.reply({ content: "Anti-spam **enabled**.", ephemeral: true });
      }
      if (sub === "off") {
        await setGuildConfig(ctx, guildId, { spam_enabled: false });
        return interaction.reply({ content: "Anti-spam **disabled**.", ephemeral: true });
      }
      if (sub === "action") {
        const type = interaction.options.getString("type");
        await setGuildConfig(ctx, guildId, { spam_action: type });
        return interaction.reply({ content: `Spam action set to **${type}**.`, ephemeral: true });
      }
    }

    if (group === "link") {
      if (sub === "on") {
        await setGuildConfig(ctx, guildId, { link_enabled: true });
        return interaction.reply({ content: "Anti-link **enabled**.", ephemeral: true });
      }
      if (sub === "off") {
        await setGuildConfig(ctx, guildId, { link_enabled: false });
        return interaction.reply({ content: "Anti-link **disabled**.", ephemeral: true });
      }
      if (sub === "whitelist") {
        const rawDomain = interaction.options.getString("domain");
        const domain = rawDomain.toLowerCase().replace(/^https?:\/\//, "").split("/")[0];
        const existing = await Whitelist.findOne({ guildId, domain });
        if (existing) {
          return interaction.reply({ content: `\`${domain}\` is already whitelisted.`, ephemeral: true });
        }
        await Whitelist.create({ guildId, domain });
        return interaction.reply({ content: `Domain \`${domain}\` added to the link whitelist.`, ephemeral: true });
      }
    }

    if (group === "alt") {
      if (sub === "on") {
        await setGuildConfig(ctx, guildId, { alt_enabled: true });
        return interaction.reply({ content: "Anti-alt **enabled**.", ephemeral: true });
      }
      if (sub === "off") {
        await setGuildConfig(ctx, guildId, { alt_enabled: false });
        return interaction.reply({ content: "Anti-alt **disabled**.", ephemeral: true });
      }
      if (sub === "age") {
        const days = interaction.options.getInteger("days");
        await setGuildConfig(ctx, guildId, { alt_min_age_days: days });
        return interaction.reply({ content: `Minimum account age set to **${days} days**.`, ephemeral: true });
      }
    }

    return interaction.reply({ content: "Unknown subcommand.", ephemeral: true });
  }

  return { data, execute };
};
