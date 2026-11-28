import { z } from "zod";
import { bossQueue, createDb, loadRootEnv, runMigrations, startBoss, type QueuePayloads } from "@ketryx/server";
import { assertAttributionTag } from "@ketryx/chain";
import { ketryxJobsClient } from "./chain.js";
import { processOpenJob } from "./openJob.js";

loadRootEnv();

const env = z
  .object({
    DATABASE_URL: z.string().min(1),
    CHAIN_ID: z.coerce.number().int().default(42220),
    CELO_RPC: z.url().optional(),
    OPERATOR_PK: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
    KETRYX_TAG: z.string(),
    KETRYX_JOBS_ADDRESS: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  })
  .parse(process.env);
assertAttributionTag(env.KETRYX_TAG);

const { db, close } = createDb(env.DATABASE_URL);
await runMigrations(db);
const boss = await startBoss(env.DATABASE_URL);
const queue = bossQueue(boss);
const chain = ketryxJobsClient({
  chainId: env.CHAIN_ID,
  rpcUrl: env.CELO_RPC,
  operatorPk: env.OPERATOR_PK as `0x${string}`,
  tag: env.KETRYX_TAG,
  address: env.KETRYX_JOBS_ADDRESS as `0x${string}`,
});

// One open-job at a time: the OPERATOR key's nonces stay sequential.
await boss.work<QueuePayloads["open-job"]>("open-job", { batchSize: 1 }, async ([job]) => {
  if (!job) return;
  const outcome = await processOpenJob({ db, chain, queue }, job.data.jobId);
  console.log(`[open-job] ${job.data.jobId}: ${outcome}`);
});

console.log("Ketryx workers running: open-job");

const shutdown = async () => {
  await boss.stop({ graceful: true, timeout: 30_000 });
  await close();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
