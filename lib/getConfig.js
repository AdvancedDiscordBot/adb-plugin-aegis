"use strict";

const pendingWrites = new WeakMap();

const DEFAULTS = {
  log_channel_id: null,
  // module enabled flags
  raid_enabled: false,
  spam_enabled: false,
  link_enabled: false,
  alt_enabled: false,
  // raid
  raid_joins: 10,
  raid_seconds: 10,
  raid_lockdown_active: false,
  // spam
  spam_messages: 5,
  spam_seconds: 3,
  spam_action: "mute",
  // link
  link_block_invites: true,
  // alt
  alt_min_age_days: 7,
  alt_action: "flag",
};

/**
 * Load per-guild plugin config merged with defaults.
 * @param {object} ctx - ADB plugin context
 * @param {string} guildId
 * @returns {Promise<object>}
 */
async function getGuildConfig(ctx, guildId) {
  const record = await ctx.db.getPluginConfig(guildId, "adb-plugin-aegis");
  return Object.assign({}, DEFAULTS, record?.data || {});
}

/**
 * Patch per-guild plugin config (shallow merge over existing data).
 * @param {object} ctx - ADB plugin context
 * @param {string} guildId
 * @param {object} patch - fields to update
 */
async function setGuildConfig(ctx, guildId, patch) {
	if (!pendingWrites.has(ctx)) pendingWrites.set(ctx, new Map());
	const writes = pendingWrites.get(ctx);
	const write = (writes.get(guildId) || Promise.resolve()).catch(() => {}).then(async () => {
		const config = await getGuildConfig(ctx, guildId);
		return ctx.db.updatePluginConfig(guildId, "adb-plugin-aegis", { ...config, ...patch });
	});
	writes.set(guildId, write);
	try {
		return await write;
	} finally {
		if (writes.get(guildId) === write) writes.delete(guildId);
	}
}

module.exports = { getGuildConfig, setGuildConfig, DEFAULTS };
