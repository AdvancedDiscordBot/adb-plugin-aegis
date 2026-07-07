"use strict";

const { Schema } = require("mongoose");

const WhitelistSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  domain: { type: String, required: true },
});

module.exports = WhitelistSchema;
