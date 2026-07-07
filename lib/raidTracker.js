"use strict";

// Map<guildId, Array<timestamp>>
const joinLog = new Map();

/**
 * Record a join for a guild and return the current timestamp array.
 * @param {string} guildId
 * @returns {number[]} array of join timestamps for this guild
 */
function recordJoin(guildId) {
  const times = joinLog.get(guildId) || [];
  times.push(Date.now());
  joinLog.set(guildId, times);
  return times;
}

/**
 * Check whether the join timestamps constitute a raid.
 * @param {number[]} joinTimes - array of timestamps (ms)
 * @param {number} threshold - minimum joins to trigger
 * @param {number} windowSeconds - sliding window size
 * @returns {boolean}
 */
function isRaid(joinTimes, threshold, windowSeconds) {
  const cutoff = Date.now() - windowSeconds * 1000;
  const recent = joinTimes.filter((t) => t > cutoff);
  return recent.length >= threshold;
}

/**
 * Clear join log for a guild (e.g., after lockdown triggered).
 * @param {string} guildId
 */
function clearGuild(guildId) {
  joinLog.delete(guildId);
}

module.exports = { recordJoin, isRaid, clearGuild, joinLog };
