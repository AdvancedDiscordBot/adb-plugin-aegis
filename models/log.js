"use strict";

const { Schema } = require("mongoose");

const LogSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  module: {
    type: String,
    enum: ["raid", "spam", "link", "alt"],
    required: true,
  },
  action: { type: String, required: true },
  targetUserId: { type: String, default: null },
  // Same value as targetUserId; duplicated so the platform's member-scope
  // query ({guildId, userId}) can find a member's own log entries.
  userId: { type: String, default: null, index: true },
  reason: { type: String, default: "" },
  triggeredAt: { type: Date, default: Date.now },
});

module.exports = LogSchema;
