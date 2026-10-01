"use strict";

const cron = require("node-cron");
const { getGuildConfig } = require("./lib/getConfig");
const createLockdown = require("./lib/lockdown");
const { recordJoin, isRaid, clearGuild, joinLog } = require("./lib/raidTracker");
const { recordMessage, isSpam, clearUser, userLog } = require("./lib/spamTracker");
const { logAction } = require("./lib/logAction");
const createAntimodCommand = require("./commands/antimod");
const createAntiraidCommand = require("./commands/antiraid");
const LogSchema = require("./models/log");
const WhitelistSchema = require("./models/whitelist");

/**
 * Main plugin load function — called by ADB when the plugin is activated.
 * @param {object} ctx - ADB plugin context
 */
async function load(ctx) {
  // Register mongoose models (namespaced automatically by ADB)
  const AegisLog = ctx.defineModel("log", LogSchema);
  const Whitelist = ctx.defineModel("whitelist", WhitelistSchema);
  const lockdown = createLockdown(ctx);

  // Register slash commands
  ctx.registerCommand(createAntimodCommand(ctx, AegisLog, Whitelist));
  ctx.registerCommand(createAntiraidCommand(ctx, AegisLog, lockdown));

  // -------------------------------------------------------------------------
  // Event: guildMemberAdd — anti-alt + anti-raid
  // -------------------------------------------------------------------------
  ctx.registerEvent("guildMemberAdd", async (member) => {
    const guildId = member.guild.id;
    let config;
    try {
      config = await getGuildConfig(ctx, guildId);
    } catch (err) {
      ctx.logger.error("[Aegis] guildMemberAdd: failed to load config", err);
      return;
    }

    // --- Anti-alt ---
    if (config.alt_enabled) {
      const accountAgeDays = (Date.now() - member.user.createdAt.getTime()) / 86400000;
      if (accountAgeDays < config.alt_min_age_days) {
        if (config.alt_action === "kick") {
          await member
            .kick(`[Aegis] Account too new (${Math.floor(accountAgeDays)}d old, min ${config.alt_min_age_days}d)`)
            .catch(() => {});
          await logAction(ctx, AegisLog, guildId, {
            module: "alt",
            action: "kick",
            targetUserId: member.id,
            reason: `Account age: ${Math.floor(accountAgeDays)}d (min ${config.alt_min_age_days}d)`,
          });
        } else {
          await logAction(ctx, AegisLog, guildId, {
            module: "alt",
            action: "flag",
            targetUserId: member.id,
            reason: `Account age: ${Math.floor(accountAgeDays)}d (min ${config.alt_min_age_days}d)`,
          });
        }
      }
    }

    // --- Anti-raid ---
    if (config.raid_enabled && !config.raid_lockdown_active) {
      const times = recordJoin(guildId);
      if (isRaid(times, config.raid_joins, config.raid_seconds)) {
        clearGuild(guildId);
        await triggerLockdown(ctx, member.guild, guildId, config, AegisLog, lockdown);
      }
    }
  });

  // -------------------------------------------------------------------------
  // Event: messageCreate — anti-link + anti-spam
  // -------------------------------------------------------------------------
  ctx.registerEvent("messageCreate", async (message) => {
    if (message.author.bot || !message.guild) return;

    const guildId = message.guild.id;
    let config;
    try {
      config = await getGuildConfig(ctx, guildId);
    } catch (err) {
      ctx.logger.error("[Aegis] messageCreate: failed to load config", err);
      return;
    }

    // --- Anti-link ---
    if (config.link_enabled) {
      const hasInvite = /discord\.gg\/[a-zA-Z0-9]+/.test(message.content);
      const urlMatches = message.content.match(/https?:\/\/[^\s]+/gi);

      let blocked = false;

      if (hasInvite && config.link_block_invites) blocked = true;

      if (!blocked && urlMatches) {
        const whitelist = await Whitelist.find({ guildId }).lean();
        const allowedDomains = whitelist.map((w) => w.domain.toLowerCase());

        const domains = urlMatches.map((url) => {
          try {
            return new URL(url).hostname.toLowerCase();
          } catch {
            return "";
          }
        });

        if (domains.some((d) => d && !allowedDomains.includes(d))) blocked = true;
      }

      if (blocked) {
        await message.delete().catch(() => {});
        await logAction(ctx, AegisLog, guildId, {
          module: "link",
          action: "delete",
          targetUserId: message.author.id,
          reason: "Blocked link or invite",
        });
        return; // skip spam check for this message
      }
    }

    // --- Anti-spam ---
    if (config.spam_enabled) {
      const messages = recordMessage(guildId, message.author.id, message.content);
      if (isSpam(messages, config.spam_messages, config.spam_seconds)) {
        clearUser(guildId, message.author.id);
        await message.delete().catch(() => {});

        const member = message.member;
        if (member) {
          const action = config.spam_action;
          if (action === "mute") {
            await member.timeout(10 * 60 * 1000, "[Aegis] Spam detected").catch(() => {});
          } else if (action === "kick") {
            await member.kick("[Aegis] Spam detected").catch(() => {});
          } else if (action === "ban") {
            await member.ban({ reason: "[Aegis] Spam detected" }).catch(() => {});
          }
          // "warn" action: message deleted, no further punishment
        }

        await logAction(ctx, AegisLog, guildId, {
          module: "spam",
          action: config.spam_action,
          targetUserId: message.author.id,
          reason: "Spam detected",
        });
      }
    }
  });

  // -------------------------------------------------------------------------
  // Cleanup cron — prune in-memory trackers every 5 minutes
  // -------------------------------------------------------------------------
  const cleanupTask = cron.schedule("*/5 * * * *", () => {
    const cutoff = Date.now() - 60 * 1000;

    // Prune raidTracker
    for (const [guildId, times] of joinLog.entries()) {
      const filtered = times.filter((t) => t > cutoff);
      if (filtered.length === 0) joinLog.delete(guildId);
      else joinLog.set(guildId, filtered);
    }

    // Prune spamTracker
    for (const [key, entry] of userLog.entries()) {
      const filtered = entry.messages.filter((m) => m.ts > cutoff);
      if (filtered.length === 0) userLog.delete(key);
      else entry.messages = filtered;
    }
  });

  // -------------------------------------------------------------------------
  // Cleanup on unload
  // -------------------------------------------------------------------------
  ctx.hooks.on("onPluginUnload", ({ pluginName }) => {
    if (pluginName === "adb-plugin-aegis") {
      cleanupTask.stop();
      ctx.logger.info("[Aegis] Cleanup task stopped on unload");
    }
  });

  ctx.logger.info("[Aegis] Plugin loaded — anti-raid, anti-spam, anti-link, anti-alt ready");
}

// ---------------------------------------------------------------------------
// Internal helper — activate server lockdown
// ---------------------------------------------------------------------------
async function triggerLockdown(ctx, guild, guildId, config, AegisLog, lockdown) {
  try {
    const result = await lockdown(guild, true);
    if (!result.changed) return;
    if (result.failures.length) {
      await logAction(ctx, AegisLog, guildId, {
        module: "raid", action: "lockdown_failed", targetUserId: null,
        reason: result.failures.join("; ").slice(0, 1024),
      });
      ctx.logger.error(`[Aegis] Lockdown incomplete in guild ${guildId}`, result.failures);
      return;
    }

    await logAction(ctx, AegisLog, guildId, {
      module: "raid",
      action: "lockdown",
      targetUserId: null,
      reason: "Raid detected — auto lockdown",
    });

    if (config.log_channel_id) {
      const ch = guild.channels.cache.get(config.log_channel_id);
      if (ch?.isTextBased?.()) {
        await ch
          .send("🔒 **[Aegis] Raid detected — lockdown activated.** Use `/antiraid lockdown` to lift.")
          .catch(() => {});
      }
    }

    ctx.logger.warn(`[Aegis] Lockdown triggered in guild ${guildId}`);
  } catch (err) {
    ctx.logger.error(`[Aegis] Lockdown failed in guild ${guildId}`, err);
  }
}

module.exports = { load };
