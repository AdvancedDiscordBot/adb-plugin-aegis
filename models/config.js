"use strict";

// Guild configuration is stored via ctx.db.getPluginConfig / ctx.db.updatePluginConfig.
// No separate mongoose model is needed for config; this file is a placeholder
// that documents the shape of the stored data blob.
//
// Stored under: plugin_adb-plugin-aegis_config (internal ADB key)
//
// Shape (see lib/getConfig.js DEFAULTS for all fields):
// {
//   log_channel_id: string | null,
//   raid_enabled: boolean,
//   spam_enabled: boolean,
//   link_enabled: boolean,
//   alt_enabled: boolean,
//   raid_joins: number,
//   raid_seconds: number,
//   raid_lockdown_active: boolean,
//   spam_messages: number,
//   spam_seconds: number,
//   spam_action: "warn" | "mute" | "kick" | "ban",
//   link_block_invites: boolean,
//   alt_min_age_days: number,
//   alt_action: "flag" | "kick",
// }

module.exports = {};
