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
  reason: { type: String, default: "" },
  triggeredAt: { type: Date, default: Date.now },
});

module.exports = LogSchema;
