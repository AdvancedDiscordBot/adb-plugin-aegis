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
      return JSON.parse(JSON.stringify(pluginConfigs.get(key) || { data: {} }));
    },
    async updatePluginConfig(guildId, pName, data) {
      const key = `${guildId}:${pName}`;
      const config = JSON.parse(JSON.stringify({ guildId, pluginName: pName, data }));
      pluginConfigs.set(key, config);
      return config;
    },
  };

  // --- defineModel — fake mongoose model backed by in-memory array ---
  function defineModel(modelName, schema) {
    const fullName = `plugin_${pluginName}_${modelName}`;
    if (!modelStores.has(fullName)) modelStores.set(fullName, []);
    const store = modelStores.get(fullName);

    const model = {
      modelName: fullName,
      find(query = {}) {
        const results = store.filter((doc) => Object.entries(query).every(([key, value]) => doc[key] === value));
        return {
          lean: async () => results.map((doc) => ({ ...doc })),
          then: (resolve, reject) => Promise.resolve(results).then(resolve, reject),
        };
      },
      async findOne(query = {}) {
        return store.find((doc) => Object.entries(query).every(([key, value]) => doc[key] === value)) || null;
      },
      async create(doc) {
        const entry = { ...doc, _id: String(Math.random()) };
        for (const [key, path] of Object.entries(schema.paths)) {
          if (entry[key] === undefined && path.defaultValue !== undefined) {
            entry[key] = path.getDefault(null, false);
          }
        }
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

  const ctx = {
    client,
    db,
    models: null,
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

  for (const key of Object.keys(ctx)) {
    Object.defineProperty(ctx, key, { writable: key === "models", configurable: false });
  }
  return Object.preventExtensions(ctx);
}

module.exports = { createMockCtx };
