import { serve } from "@hono/node-server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { bossQueue, createDb, loadRootEnv, runMigrations, startBoss } from "@ketryx/server";
import { createApp } from "./app.js";
import { loadApiConfig } from "./config.js";
import { cachedVerifier, selfRequesterVerifier } from "./requester.js";

loadRootEnv();
const config = loadApiConfig();
const { db, close } = createDb(config.DATABASE_URL);
await runMigrations(db);
const boss = await startBoss(config.DATABASE_URL);

const apiKey = config.X402_API_KEY;
const facilitator = new HTTPFacilitatorClient({
  url: config.X402_FACILITATOR,
  createAuthHeaders: async () => {
    const h: Record<string, string> = apiKey ? { "X-API-Key": apiKey } : {};
    return { verify: h, settle: h, supported: h };
  },
});

const app = createApp({
  db,
  queue: bossQueue(boss),
  config,
  facilitator,
  verifier: cachedVerifier(selfRequesterVerifier(config.SELF_NETWORK, config.CELO_RPC)),
});

const server = serve({ fetch: app.fetch, port: config.PORT }, (info) => {
  console.log(`Ketryx API listening on :${info.port}`);
});

const shutdown = async () => {
  server.close();
  await boss.stop({ graceful: true, timeout: 10_000 });
  await close();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
