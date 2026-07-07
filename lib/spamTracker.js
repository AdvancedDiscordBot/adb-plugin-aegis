"use strict";

// Map<`${guildId}:${userId}`, { messages: Array<{content: string, ts: number}> }>
const userLog = new Map();

/**
 * Record a message for a user in a guild.
 * Prunes entries older than 60 seconds to keep memory bounded.
 * @param {string} guildId
 * @param {string} userId
 * @param {string} content
 * @returns {{ content: string, ts: number }[]} current message array for this user
 */
function recordMessage(guildId, userId, content) {
  const key = `${guildId}:${userId}`;
  const entry = userLog.get(key) || { messages: [] };
  const cutoff = Date.now() - 60 * 1000;
  // prune messages older than 60s
  entry.messages = entry.messages.filter((m) => m.ts > cutoff);
  entry.messages.push({ content, ts: Date.now() });
  userLog.set(key, entry);
  return entry.messages;
}

/**
 * Determine whether a user's recent messages constitute spam.
 * Triggers on:
 *  - >= threshold identical message contents within the window, OR
 *  - any single message with >= threshold user/role mentions
 * @param {{ content: string, ts: number }[]} messages
 * @param {number} threshold
 * @param {number} windowSeconds
 * @returns {boolean}
 */
function isSpam(messages, threshold, windowSeconds) {
  const cutoff = Date.now() - windowSeconds * 1000;
  const recent = messages.filter((m) => m.ts > cutoff);

  // Check for duplicate messages
  const counts = new Map();
  for (const m of recent) {
    const normalized = m.content.trim().toLowerCase();
    counts.set(normalized, (counts.get(normalized) || 0) + 1);
    if (counts.get(normalized) >= threshold) return true;
  }

  // Check for mass mentions in the most recent message
  const latest = messages[messages.length - 1];
  if (latest) {
    const mentionCount = (latest.content.match(/<@[!&]?\d+>/g) || []).length;
    if (mentionCount >= threshold) return true;
  }

  return false;
}

/**
 * Clear message log for a user in a guild.
 * @param {string} guildId
 * @param {string} userId
 */
function clearUser(guildId, userId) {
  userLog.delete(`${guildId}:${userId}`);
}

module.exports = { recordMessage, isSpam, clearUser, userLog };
