import http from "node:http";
import { Pool } from "pg";
import { createAiProvider } from "./ai/provider.js";
import { createApp } from "./app.js";
import { hashPassword } from "./auth/security.js";
import { loadConfig } from "./config.js";
import { RedisRateLimiter, RedisRealtimeBus } from "./realtime/redisBus.js";
import { attachWsHub } from "./realtime/wsHub.js";
import { startDemoSimulatorLoop } from "./simulator/demoSimulator.js";
import { InMemoryRateLimiter, InMemoryRealtimeBus, MemoryStore } from "./store/memoryStore.js";
import { runMigrations } from "./store/migrate.js";
import { PgStore } from "./store/pgStore.js";
import type { ApiStore, RateLimiter, RealtimeBus } from "./store/types.js";

async function main(): Promise<void> {
  const config = loadConfig();

  let store: ApiStore;
  if (config.storageDriver === "postgres") {
    if (!config.databaseUrl) {
      throw new Error("DATABASE_URL is required when STORAGE_DRIVER=postgres.");
    }
    const pool = new Pool({ connectionString: config.databaseUrl });
    await runMigrations(pool);
    store = new PgStore(pool);
  } else {
    store = new MemoryStore();
  }

  const bus: RealtimeBus = config.redisUrl
    ? new RedisRealtimeBus(config.redisUrl)
    : new InMemoryRealtimeBus();

  const rateLimiter: RateLimiter = config.redisUrl
    ? new RedisRateLimiter(config.redisUrl)
    : new InMemoryRateLimiter();

  const adminSeed = config.adminSeed
    ? {
        email: config.adminSeed.email,
        name: config.adminSeed.name,
        passwordHash: await hashPassword(config.adminSeed.password)
      }
    : null;

  await store.ensureSeedData(adminSeed);

  const aiProvider = createAiProvider(config);
  const app = createApp({ config, store, bus, rateLimiter, aiProvider });
  const server = http.createServer(app);
  const wsHub = attachWsHub({
    server,
    store,
    bus,
    trustedProxyHops: config.trustProxyHops
  });

  const demoLoop = config.demoSimulatorEnabled
    ? startDemoSimulatorLoop({
        tickMs: config.demoTickMs,
        store,
        bus,
        aiProvider,
        onError: (err) => console.error("Demo simulator tick error:", err)
      })
    : null;

  await new Promise<void>((resolve) => {
    server.listen(config.port, () => {
      console.log(
        `Krikbuzz API listening on port ${config.port} (storage=${config.storageDriver}, redis=${Boolean(config.redisUrl)})`
      );
      resolve();
    });
  });

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`Shutting down on ${signal}...`);
    demoLoop?.stop();
    await wsHub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await Promise.allSettled([rateLimiter.close(), bus.close(), store.close()]);
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("Failed to start Krikbuzz API:", err);
  process.exit(1);
});
