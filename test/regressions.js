"use strict";

const assert = require("node:assert/strict");
const { Collection, PermissionFlagsBits: P, PermissionsBitField, ChannelType } = require("discord.js");
const { createMockCtx } = require("./mock-ctx");
const { load } = require("../index");

module.exports = async function runRegressions() {
	let passed = 0;
	let failed = 0;
	const contexts = [];
	async function test(name, fn) {
		try {
			await fn();
			passed++;
			console.log(`  PASS  ${name}`);
		} catch (error) {
			failed++;
			console.error(`  FAIL  ${name}`, error);
		} finally {
			for (const ctx of contexts.splice(0)) ctx.hooks.emit("onPluginUnload", { pluginName: "adb-plugin-aegis" });
		}
	}

	async function setup(verificationLevel = 1) {
		const ctx = createMockCtx();
		contexts.push(ctx);
		await load(ctx);
		const states = new Map([
			["allow", { allow: P.SendMessages | P.EmbedLinks, deny: 0n }],
			["deny", { allow: 0n, deny: P.SendMessages | P.AttachFiles }],
			["neutral", { allow: P.ViewChannel, deny: P.AttachFiles }],
			["absent", null],
		]);
		const changes = [];
		const editFailures = new Set();
		const permissionFailures = new Set();
		let verificationFailure = false;
		const guild = {
			id: "guild", verificationLevel,
			roles: { everyone: { id: "guild" } },
			members: { me: { id: "bot", permissions: new PermissionsBitField([P.ManageGuild, P.ManageRoles]) } },
			fetch: async () => guild,
			setVerificationLevel: async (level) => {
				if (verificationFailure) throw new Error("verification rejected");
				changes.push(["verification", level]);
				guild.verificationLevel = level;
			},
		};
		function channel(id) {
			const current = states.get(id);
			return {
				id, type: ChannelType.GuildText, isTextBased: () => true,
				permissionsFor: () => new PermissionsBitField(permissionFailures.has(id) ? [] : [P.ManageRoles]),
				permissionOverwrites: {
					cache: new Collection(current ? [[guild.id, { allow: new PermissionsBitField(current.allow), deny: new PermissionsBitField(current.deny) }]] : []),
					edit: async (role, patch) => {
						if (editFailures.has(id)) throw new Error(`edit rejected for ${id}`);
						assert.equal(typeof role === "string" ? role : role.id, guild.id);
						assert.deepEqual(Object.keys(patch), ["SendMessages"], "other permission bits must not be replaced");
						const state = states.get(id) || { allow: 0n, deny: 0n };
						state.allow &= ~P.SendMessages;
						state.deny &= ~P.SendMessages;
						if (patch.SendMessages === true) state.allow |= P.SendMessages;
						if (patch.SendMessages === false) state.deny |= P.SendMessages;
						states.set(id, state);
						changes.push([id, patch.SendMessages]);
						// Like discord.js, editing does not synchronously update the gateway cache.
					},
					delete: async () => {
						if (editFailures.has(id)) throw new Error(`delete rejected for ${id}`);
						states.set(id, null);
						changes.push([id, "deleted overwrite"]);
					},
				},
			};
		}
		guild.channels = {
			cache: new Collection([...states.keys()].map((id) => [id, channel(id)])),
			fetch: async (id) => id ? (states.has(id) ? channel(id) : null) : new Collection([...states.keys()].map((key) => [key, channel(key)])),
		};
		ctx.client.guilds.cache.set(guild.id, guild);
		function interaction(permissions = [P.ModerateMembers]) {
			const replies = [];
			return {
				guild, guildId: guild.id, user: { id: "mod", tag: "Mod#0001" },
				memberPermissions: new PermissionsBitField(permissions), replies,
				options: { getSubcommand: () => "lockdown" },
				reply: async (payload) => replies.push(payload),
				deferReply: async () => {}, editReply: async (payload) => replies.push(payload),
			};
		}
		async function toggle() {
			const i = interaction();
			await ctx.registeredCommands.get("antiraid").execute(i, ctx.client);
			return JSON.stringify(i.replies);
		}
		return { ctx, guild, states, changes, editFailures, permissionFailures, interaction, toggle,
			verificationFails: (value) => { verificationFailure = value; },
			config: async () => (await ctx.db.getPluginConfig(guild.id, "adb-plugin-aegis")).data,
		};
	}

	await test("independent configuration commands preserve existing settings and concurrent patches", async () => {
		const h = await setup();
		const execute = async (group, sub, values = {}) => {
			const i = h.interaction([P.Administrator]);
			i.options = { getSubcommandGroup: () => group, getSubcommand: () => sub,
				getInteger: (name) => values[name], getString: (name) => values[name] };
			await h.ctx.registeredCommands.get("antimod").execute(i, h.ctx.client);
		};
		await execute("raid", "threshold", { joins: 17, seconds: 23 });
		await Promise.all([execute("raid", "on"), execute("spam", "on")]);
		const config = await h.config();
		assert.equal(config.raid_joins, 17);
		assert.equal(config.raid_seconds, 23);
		assert.equal(config.raid_enabled, true);
		assert.equal(config.spam_enabled, true);
	});

	await test("manual lockdown round-trips allow, deny, neutral, absent and every verification level", async () => {
		for (const level of [0, 1, 2, 3, 4]) {
			const h = await setup(level);
			const before = structuredClone(h.states);
			await h.ctx.db.updatePluginConfig("guild", "adb-plugin-aegis", { spam_enabled: true });
			const activated = await h.toggle();
			assert.match(activated, /activated/i);
			assert.ok(h.guild.verificationLevel >= level, "lockdown must never lower verification");
			assert.equal((await h.config()).spam_enabled, true);
			assert.ok([...h.states.values()].every((state) => state.deny & P.SendMessages));
			await load(h.ctx); // saved snapshot must survive reloading the plugin
			const lifted = await h.toggle();
			assert.match(lifted, /lifted/i);
			assert.deepEqual(h.states, before);
			assert.equal(h.guild.verificationLevel, level);
			assert.equal((await h.config()).raid_lockdown_active, false);
		}
	});

	await test("auto-raid lockdown and manual restore share the original snapshot", async () => {
		const h = await setup(0);
		const before = structuredClone(h.states);
		await h.ctx.db.updatePluginConfig("guild", "adb-plugin-aegis", { raid_enabled: true, raid_joins: 1, raid_seconds: 10 });
		await Promise.all(Array.from({ length: 3 }, (_, n) => h.ctx.emitEvent("guildMemberAdd", {
			guild: h.guild, id: `join-${n}`, user: { createdAt: new Date(0) },
		})));
		assert.equal((await h.config()).raid_lockdown_active, true);
		assert.equal(h.guild.verificationLevel, 3);
		assert.ok([...h.states.values()].every((state) => state?.deny & P.SendMessages));
		assert.equal(h.ctx.modelStores.get("plugin_adb-plugin-aegis_log").filter((entry) => entry.action === "lockdown").length, 1);
		assert.match(await h.toggle(), /lifted/i);
		assert.deepEqual(h.states, before);
		assert.equal(h.guild.verificationLevel, 0);
	});

	await test("restore does not touch newly created channels or discard unrelated permission changes", async () => {
		const h = await setup();
		assert.match(await h.toggle(), /activated/i);
		h.states.set("new-channel", { allow: 0n, deny: P.SendMessages });
		h.states.get("absent").deny |= P.AttachFiles;
		h.states.get("allow").allow |= P.ReadMessageHistory;
		await h.toggle();
		assert.deepEqual(h.states.get("new-channel"), { allow: 0n, deny: P.SendMessages });
		assert.deepEqual(h.states.get("absent"), { allow: 0n, deny: P.AttachFiles });
		assert.ok(h.states.get("allow").allow & P.ReadMessageHistory);
	});

	await test("failed channel activation remains recoverable and is not reported as successful", async () => {
		const h = await setup();
		const before = structuredClone(h.states);
		h.editFailures.add("allow");
		assert.match(await h.toggle(), /incomplete: Channel allow: edit rejected/);
		assert.equal((await h.config()).raid_lockdown_active, true);
		h.editFailures.clear();
		await h.toggle();
		assert.deepEqual(h.states, before);
		assert.equal(h.guild.verificationLevel, 1);
	});

	await test("failed restore retains the snapshot so a later retry can complete", async () => {
		const h = await setup();
		const before = structuredClone(h.states);
		assert.match(await h.toggle(), /activated/i);
		h.editFailures.add("allow");
		assert.match(await h.toggle(), /incomplete: Channel allow: edit rejected/);
		assert.equal((await h.config()).raid_lockdown_active, true);
		h.editFailures.clear();
		await h.toggle();
		assert.deepEqual(h.states, before);
		assert.equal((await h.config()).raid_lockdown_active, false);
	});

	await test("verification failures are visible and retain recovery state", async () => {
		const h = await setup();
		h.verificationFails(true);
		assert.match(await h.toggle(), /incomplete: Verification: verification rejected/);
		h.verificationFails(false);
		assert.match(await h.toggle(), /lifted/i);
		assert.match(await h.toggle(), /activated/i);
		h.verificationFails(true);
		assert.match(await h.toggle(), /incomplete: Verification: verification rejected/);
		assert.equal((await h.config()).raid_lockdown_active, true);
		h.verificationFails(false);
		await h.toggle();
		assert.equal(h.guild.verificationLevel, 1);
	});

	await test("bot needs Manage Guild and effective Manage Roles before changing lockdown state", async () => {
		for (const missing of ["guild", "channel"]) {
			const h = await setup();
			if (missing === "guild") h.guild.members.me.permissions.remove(P.ManageGuild);
			else h.permissionFailures.add("neutral");
			assert.match(await h.toggle(), /permission|Manage Guild|Manage Roles/i);
			assert.equal(h.changes.length, 0);
			assert.notEqual((await h.config()).raid_lockdown_active, true);
		}
	});

	await test("unauthorized callers cannot toggle lockdown", async () => {
		const h = await setup();
		const i = h.interaction([]);
		await h.ctx.registeredCommands.get("antiraid").execute(i, h.ctx.client);
		assert.match(JSON.stringify(i.replies), /permission/i);
		assert.equal(h.changes.length, 0);
	});

	await test("snapshot write failure prevents destructive changes", async () => {
		const h = await setup();
		h.ctx.db.updatePluginConfig = async () => { throw new Error("database unavailable"); };
		assert.match(await h.toggle(), /failed|unavailable/i);
		assert.equal(h.changes.length, 0);
	});

	await test("legacy active lockdown without a snapshot never guesses permissions or verification", async () => {
		const h = await setup(3);
		await h.ctx.db.updatePluginConfig("guild", "adb-plugin-aegis", { raid_lockdown_active: true });
		assert.match(await h.toggle(), /snapshot|manual/i);
		assert.equal(h.changes.length, 0);
		assert.equal((await h.config()).raid_lockdown_active, true);
	});

	await test("real query chaining honors a whitelist only in its own guild", async () => {
		const h = await setup();
		const i = h.interaction([P.Administrator]);
		i.options = { getSubcommandGroup: () => "link", getSubcommand: () => "whitelist", getString: () => "example.com" };
		await h.ctx.registeredCommands.get("antimod").execute(i, h.ctx.client);
		for (const guildId of ["guild", "other-guild"]) {
			await h.ctx.db.updatePluginConfig(guildId, "adb-plugin-aegis", { link_enabled: true });
			let deleted = false;
			await h.ctx.emitEvent("messageCreate", { guild: { id: guildId }, author: { id: "user", bot: false },
				content: "https://example.com/page", delete: async () => { deleted = true; } });
			assert.equal(deleted, guildId !== "guild");
		}
	});

	await test("manifest declares actual lockdown permissions on every surface", async () => {
		const manifest = require("../plugin.json");
		for (const name of ["ManageRoles", "ManageGuild", "SendMessages", "EmbedLinks"]) {
			assert.ok(manifest.permissions.discord.includes(name), name);
			assert.ok(manifest.capabilities.discord.includes(name), name);
			assert.ok(manifest.discordPermissions.includes(name), name);
		}
	});

	console.log(`Aegis regressions: ${passed} passed, ${failed} failed`);
	return { passed, failed };
};
