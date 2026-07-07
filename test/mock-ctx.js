"use strict";

/**
 * mock-ctx.js — minimal ADB context mock for local testing.
 * No Discord connection or real database required.
 */

function createMockCtx({ pluginName = "adb-plugin-aegis" } = {}) {
  // --- Logger ---
  const logger = {
    info: (...a) => console.log("[INFO]", ...a),
    warn: (...a) => console.warn("[WARN]", ...a),
    error: (...a) => console.error("[ERROR]", ...a),
  };

  // --- Registered commands and events ---
  const registeredCommands = new Map();
  const registeredEvents = new Map();

  // --- Plugin configs (Map<"guildId:pluginName", { data: {} }>) ---
  const pluginConfigs = new Map();

  // --- Model storage (Map<modelName, []>) ---
  const modelStores = new Map();

  // --- Hooks ---
  const hookHandlers = new Map();

  // --- DB ---
  const db = {
    async getPluginConfig(guildId, pName) {
      const key = `${guildId}:${pName}`;
      return pluginConfigs.get(key) || { data: {} };
    },
    async updatePluginConfig(guildId, pName, patch) {
      const key = `${guildId}:${pName}`;
      const existing = pluginConfigs.get(key) || { data: {} };
      Object.assign(existing.data, patch);
      pluginConfigs.set(key, existing);
    },
  };

  // --- defineModel — fake mongoose model backed by in-memory array ---
  function defineModel(modelName, _schema) {
    const fullName = `plugin_${pluginName}_${modelName}`;
    if (!modelStores.has(fullName)) modelStores.set(fullName, []);
    const store = modelStores.get(fullName);

    const model = {
      modelName: fullName,
      async find(_query) {
        return [...store];
      },
      async findOne(_query) {
        return store[0] || null;
      },
      async create(doc) {
        const entry = { ...doc, _id: String(Math.random()) };
        store.push(entry);
        return entry;
      },
      async deleteMany() {
        store.length = 0;
        return { deletedCount: store.length };
      },
      // allow chaining .lean() from Whitelist.find().lean()
      lean() {
        return this;
      },
    };

    // Make find() return an object with .lean()
    const origFind = model.find.bind(model);
    model.find = async function (query) {
      const results = await origFind(query);
      return {
        // support: await Whitelist.find({ guildId }).lean()
        lean: () => results,
        then: (resolve, reject) => Promise.resolve(results).then(resolve, reject),
        [Symbol.iterator]: results[Symbol.iterator].bind(results),
      };
    };

    return model;
  }

  // --- registerCommand ---
  function registerCommand({ data, execute }) {
    registeredCommands.set(data.name, { data, execute });
    logger.info(`[mock] Command registered: /${data.name}`);
  }

  // --- registerEvent ---
  function registerEvent(eventName, handler) {
    if (!registeredEvents.has(eventName)) registeredEvents.set(eventName, []);
    registeredEvents.get(eventName).push(handler);
    logger.info(`[mock] Event registered: ${eventName}`);
  }

  // --- hooks ---
  const hooks = {
    on(hookName, handler) {
      if (!hookHandlers.has(hookName)) hookHandlers.set(hookName, []);
      hookHandlers.get(hookName).push(handler);
    },
    emit(hookName, ...args) {
      for (const h of hookHandlers.get(hookName) || []) h(...args);
    },
  };

  // --- Fake discord.js Client (minimal) ---
  const client = {
    guilds: {
      cache: new Map(),
    },
  };

  // --- Helper: trigger a registered event ---
  async function emitEvent(eventName, ...args) {
    for (const handler of registeredEvents.get(eventName) || []) {
      await handler(...args);
    }
  }

  return {
    client,
    db,
    defineModel,
    registerCommand,
    registerEvent,
    hooks,
    logger,
    // test helpers
    registeredCommands,
    registeredEvents,
    pluginConfigs,
    modelStores,
    emitEvent,
  };
}

module.exports = { createMockCtx };
