"use strict";

const { PermissionFlagsBits, GuildVerificationLevel } = require("discord.js");
const { getGuildConfig, setGuildConfig } = require("./getConfig");

module.exports = function createLockdown(ctx) {
	const inProgress = new Set();
	return async function lockdown(guild, activate = null) {
		const guildId = guild.id;
		if (inProgress.has(guildId)) throw new Error("A lockdown change is already in progress. Try again shortly.");
		inProgress.add(guildId);
		try {
			const config = await getGuildConfig(ctx, guildId);
			const active = activate === null ? !config.raid_lockdown_active : activate;
			if (active === config.raid_lockdown_active) return { active, changed: false, failures: [] };
			let snapshot = config.raid_lockdown_snapshot;
			if (!active && (!snapshot || !Array.isArray(snapshot.channels))) {
				throw new Error("No saved lockdown snapshot. Restore channel permissions and verification manually; refusing to guess the previous settings.");
			}

			await guild.fetch();
			const me = guild.members.me || await guild.members.fetchMe();
			if (!me.permissions.has(PermissionFlagsBits.ManageGuild)) {
				throw new Error("I need the Manage Guild permission to change verification.");
			}
			const channels = await guild.channels.fetch();
			const targets = active
				? [...channels.values()].filter((channel) => channel?.isTextBased() && channel.permissionOverwrites)
				: snapshot.channels.map((entry) => channels.get(entry.id)).filter(Boolean);
			for (const channel of targets) {
				if (!channel.permissionsFor(me)?.has(PermissionFlagsBits.ManageRoles)) {
					throw new Error(`I need the Manage Roles permission in <#${channel.id}> to edit permission overwrites.`);
				}
			}

			if (active) {
				if (!Number.isInteger(guild.verificationLevel)) throw new Error("Cannot read the current verification level.");
				snapshot = {
					verificationLevel: guild.verificationLevel,
					channels: targets.map((channel) => {
						const overwrite = channel.permissionOverwrites.cache.get(guildId);
						return {
							id: channel.id,
							hadOverwrite: !!overwrite,
							sendMessages: overwrite?.deny.has(PermissionFlagsBits.SendMessages, false) ? false
								: overwrite?.allow.has(PermissionFlagsBits.SendMessages, false) ? true : null,
						};
					}),
				};
				// Persist recovery data BEFORE the first Discord mutation, including partial failures.
				await setGuildConfig(ctx, guildId, { raid_lockdown_active: true, raid_lockdown_snapshot: snapshot });
			}

			const failures = [];
			const level = active ? Math.max(GuildVerificationLevel.High, snapshot.verificationLevel) : snapshot.verificationLevel;
			if (guild.verificationLevel !== level) {
				try {
					await guild.setVerificationLevel(level);
				} catch (err) {
					failures.push(`Verification: ${err.message}`);
				}
			}
			for (const entry of snapshot.channels) {
				const channel = channels.get(entry.id);
				if (!channel) continue; // A deleted channel has nothing left to restore.
				try {
					const overwrite = channel.permissionOverwrites.cache.get(guildId);
					if (!active && !entry.hadOverwrite) {
						if (!overwrite) continue;
						const otherBits = (overwrite.allow.bitfield | overwrite.deny.bitfield) & ~PermissionFlagsBits.SendMessages;
						if (otherBits === 0n) {
							await channel.permissionOverwrites.delete(guild.roles.everyone);
							continue;
						}
					}
					await channel.permissionOverwrites.edit(guild.roles.everyone, {
						SendMessages: active ? false : entry.sendMessages,
					});
				} catch (err) {
					failures.push(`Channel ${entry.id}: ${err.message}`);
				}
			}
			if (!active && failures.length === 0) {
				await setGuildConfig(ctx, guildId, { raid_lockdown_active: false, raid_lockdown_snapshot: null });
			}
			return { active, changed: true, failures };
		} finally {
			inProgress.delete(guildId);
		}
	};
};
