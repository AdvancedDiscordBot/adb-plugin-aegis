"use strict";

/**
 * local-harness.js — smoke tests for Aegis plugin.
 * Run with: node test/local-harness.js  (or: npm test)
 * No Discord connection or real DB required.
 */

const { createMockCtx } = require("./mock-ctx");
const { load } = require("../index");
const { recordJoin, isRaid, clearGuild } = require("../lib/raidTracker");
const { recordMessage, isSpam, clearUser } = require("../lib/spamTracker");
const { getGuildConfig, setGuildConfig, DEFAULTS } = require("../lib/getConfig");

let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (condition) {
    console.log(`  PASS  ${label}`);
    passed++;
  } else {
    console.error(`  FAIL  ${label}`);
    failed++;
  }
}

async function run() {
  console.log("\n=== Aegis Plugin — Local Test Harness ===\n");

  // -----------------------------------------------------------------------
  // 1. Plugin loads without throwing
  // -----------------------------------------------------------------------
  console.log("1. Plugin load");
  const ctx = createMockCtx();
  try {
    await load(ctx);
    assert(true, "load(ctx) completed without throwing");
  } catch (err) {
    console.error("   Exception during load:", err);
    assert(false, "load(ctx) completed without throwing");
  }

  // -----------------------------------------------------------------------
  // 2. Commands registered
  // -----------------------------------------------------------------------
  console.log("\n2. Command registration");
  assert(ctx.registeredCommands.has("antimod"), 'Command "antimod" registered');
  assert(ctx.registeredCommands.has("antiraid"), 'Command "antiraid" registered');

  // -----------------------------------------------------------------------
  // 3. raidTracker
  // -----------------------------------------------------------------------
  console.log("\n3. raidTracker");

  const GUILD = "test-guild-001";
  clearGuild(GUILD);

  // Should not be a raid with 1 join
  const t1 = recordJoin(GUILD);
  assert(!isRaid(t1, 5, 10), "1 join is not a raid (threshold 5)");

  // Fill to threshold
  for (let i = 0; i < 4; i++) recordJoin(GUILD);
  const t2 = recordJoin(GUILD); // 6th join
  assert(isRaid(t2, 5, 10), "6 joins in window is a raid (threshold 5)");

  // After clearing, should not be a raid
  clearGuild(GUILD);
  const t3 = recordJoin(GUILD);
  assert(!isRaid(t3, 5, 10), "0 joins after clear is not a raid");

  // Expired timestamps should not count
  const staleJoins = [Date.now() - 20000, Date.now() - 15000]; // 15-20s ago
  assert(!isRaid(staleJoins, 2, 5), "Joins outside window (5s) do not count");
  assert(isRaid(staleJoins, 2, 30), "Same joins within wider window (30s) do count");

  // -----------------------------------------------------------------------
  // 4. spamTracker
  // -----------------------------------------------------------------------
  console.log("\n4. spamTracker");

  const USER = "user-001";
  clearUser(GUILD, USER);

  const m1 = recordMessage(GUILD, USER, "hello");
  assert(!isSpam(m1, 5, 3), "1 message is not spam");

  // Send 4 more identical messages
  for (let i = 0; i < 4; i++) recordMessage(GUILD, USER, "hello");
  const m2 = recordMessage(GUILD, USER, "hello"); // 6th identical
  assert(isSpam(m2, 5, 3), "6 identical messages is spam (threshold 5)");

  clearUser(GUILD, USER);

  // Different messages should not trigger
  const msgs = ["a", "b", "c", "d"].map((c) => recordMessage(GUILD, USER, c));
  const lastMsgs = msgs[msgs.length - 1];
  assert(!isSpam(lastMsgs, 5, 3), "4 unique messages is not spam");

  clearUser(GUILD, USER);

  // Mass mentions in a single message
  const mentions = "<@1> <@2> <@3> <@4> <@5> <@6>";
  const mMentions = recordMessage(GUILD, USER, mentions);
  assert(isSpam(mMentions, 5, 3), "Message with 6 mentions is spam (threshold 5)");

  clearUser(GUILD, USER);

  // -----------------------------------------------------------------------
  // 5. getConfig returns defaults when nothing saved
  // -----------------------------------------------------------------------
  console.log("\n5. getGuildConfig defaults");

  const ctx2 = createMockCtx();
  await load(ctx2); // register models etc.

  const cfg = await getGuildConfig(ctx2, "fresh-guild");
  assert(cfg.raid_enabled === false, "raid_enabled defaults to false");
  assert(cfg.spam_enabled === false, "spam_enabled defaults to false");
  assert(cfg.link_enabled === false, "link_enabled defaults to false");
  assert(cfg.alt_enabled === false, "alt_enabled defaults to false");
  assert(cfg.raid_joins === DEFAULTS.raid_joins, `raid_joins defaults to ${DEFAULTS.raid_joins}`);
  assert(cfg.spam_action === DEFAULTS.spam_action, `spam_action defaults to "${DEFAULTS.spam_action}"`);
  assert(cfg.alt_min_age_days === DEFAULTS.alt_min_age_days, `alt_min_age_days defaults to ${DEFAULTS.alt_min_age_days}`);

  // Patching should persist
  await setGuildConfig(ctx2, "fresh-guild", { raid_enabled: true, raid_joins: 15 });
  const cfg2 = await getGuildConfig(ctx2, "fresh-guild");
  assert(cfg2.raid_enabled === true, "raid_enabled updated to true");
  assert(cfg2.raid_joins === 15, "raid_joins updated to 15");
  assert(cfg2.spam_enabled === false, "spam_enabled still false after partial patch");

  // -----------------------------------------------------------------------
  // 6. onPluginUnload hook fires without error
  // -----------------------------------------------------------------------
  console.log("\n6. onPluginUnload hook");
  try {
    ctx.hooks.emit("onPluginUnload", { pluginName: "adb-plugin-aegis" });
    assert(true, "onPluginUnload hook fired without throwing");
  } catch (err) {
    assert(false, "onPluginUnload hook fired without throwing");
  }

  // -----------------------------------------------------------------------
  // 7. Member-scope identity fields: a flagged event must set BOTH
  //    targetUserId and userId to the target's ID (platform member pages
  //    query {guildId, userId}).
  // -----------------------------------------------------------------------
  console.log("\n7. Member-scope identity fields");
  const ctx3 = createMockCtx();
  await load(ctx3);

  const GUILD3 = "test-guild-003";
  const TARGET = "target-user-42";
  await setGuildConfig(ctx3, GUILD3, { link_enabled: true, link_block_invites: true });

  await ctx3.emitEvent("messageCreate", {
    author: { id: TARGET, bot: false },
    guild: { id: GUILD3 },
    member: null,
    content: "join my server https://discord.gg/abc123",
    delete: () => Promise.resolve(),
  });

  const logStore = ctx3.modelStores.get("plugin_adb-plugin-aegis_log") || [];
  const linkLog = logStore.find((d) => d.module === "link");
  assert(linkLog, "blocked link created a log entry");
  assert(linkLog && linkLog.targetUserId === TARGET, "log entry targetUserId === target ID");
  assert(linkLog && linkLog.userId === TARGET, "log entry userId === target ID");
  assert(logStore.every((d) => d.userId === d.targetUserId), "every log entry has userId === targetUserId");

  const regressions = await require("./regressions")();
  passed += regressions.passed;
  failed += regressions.failed;

  // -----------------------------------------------------------------------
  // Summary
  // -----------------------------------------------------------------------
  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);

  if (failed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

run().catch((err) => {
  console.error("Unhandled error in harness:", err);
  process.exit(1);
});
