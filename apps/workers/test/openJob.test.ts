import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Abi, Address, Hex } from "viem";
import { verifyTx } from "@celo/attribution-tags";
import { JOB_CATALOGUE, randomBytes32, seedCommit } from "@ketryx/core";
import { CELO_MAINNET, deployTagged, ketryxJobsAbi, publicClientFor, taggedWalletClient } from "@ketryx/chain";
import { memoryQueue, schema, seal } from "@ketryx/server";
import { createTestDb } from "@ketryx/server/testing";
import { ketryxJobsClient, type KetryxJobsClient, type OpenJobArgs } from "../src/chain.js";
import { processOpenJob } from "../src/openJob.js";

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t?.drop();
});
beforeEach(async () => {
  await t.db.execute(sql`truncate jobs cascade`);
});

const KEK = randomBytes(32).toString("hex");
const payer = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();

async function paidJob(opts: { paid?: boolean } = {}) {
  const id = randomBytes32();
  const seed = randomBytes32();
  await t.db.insert(schema.jobs).values({
    id,
    type: "SHOP_EXISTS",
    spec: { type: "SHOP_EXISTS", target: { lat: 6.6, lng: 3.35, name: "Ade Phones" } },
    specHash: randomBytes32(),
    tier: "unverified_agent",
    limitKey: `wallet:${payer}`,
    feeUsdt: JOB_CATALOGUE.SHOP_EXISTS.priceUsdt,
    payer,
    paymentTx: opts.paid === false ? null : randomBytes32(),
    paidAt: opts.paid === false ? null : new Date(),
    accessTokenHash: "00",
    maxWitnesses: 3,
    seedCommit: seedCommit(seed),
    serverSeedEnc: seal(seed, KEK, id),
  });
  return id;
}

function fakeChain(initialStatus = 0) {
  const calls: OpenJobArgs[] = [];
  let status = initialStatus;
  const chain: KetryxJobsClient = {
    readJob: async () => ({ status, commitDeadline: 1_900_000_000n, revealDeadline: 1_900_003_600n }),
    openJob: async (a) => {
      calls.push(a);
      status = 1;
      return `0x${"ab".repeat(32)}` as Hex;
    },
  };
  return { chain, calls };
}

describe("processOpenJob", () => {
  it("opens a paid job onchain, marks it FUNDED and queues the draw", async () => {
    const id = await paidJob();
    const { chain, calls } = fakeChain();
    const q = memoryQueue();
    const now = new Date("2026-12-01T10:00:00Z");
    expect(await processOpenJob({ db: t.db, chain, queue: q.queue, now: () => now }, id)).toBe("opened");

    expect(calls).toHaveLength(1);
    const [job] = await t.db.select().from(schema.jobs).where(eq(schema.jobs.id, id));
    expect(calls[0]).toMatchObject({ jobId: id, requester: payer, feeUsdt: 5_000_000n, maxWitnesses: 3, seedCommit: job!.seedCommit, paymentTx: job!.paymentTx });
    // SHOP_EXISTS: 30 min capture + 90 min draw/travel, then a 60 min reveal window
    expect(calls[0]!.commitDeadline).toBe(BigInt(now.getTime() / 1000 + 120 * 60));
    expect(calls[0]!.revealDeadline).toBe(BigInt(now.getTime() / 1000 + 180 * 60));
    expect(job).toMatchObject({ status: "FUNDED", openedTx: `0x${"ab".repeat(32)}` });
    expect(q.sent).toEqual([{ name: "draw", data: { jobId: id }, opts: { singletonKey: id } }]);
    const audits = await t.db.select().from(schema.auditLog).where(eq(schema.auditLog.ref, id));
    expect(audits.at(-1)).toMatchObject({ actor: "operator", action: "job.opened", txHash: `0x${"ab".repeat(32)}` });
  });

  it("is idempotent: a second run does nothing", async () => {
    const id = await paidJob();
    const { chain, calls } = fakeChain();
    const q = memoryQueue();
    await processOpenJob({ db: t.db, chain, queue: q.queue }, id);
    expect(await processOpenJob({ db: t.db, chain, queue: q.queue }, id)).toBe("skipped");
    expect(calls).toHaveLength(1);
    expect(q.sent).toHaveLength(1);
  });

  it("recovers when the transaction landed but wasn't recorded", async () => {
    const id = await paidJob();
    const { chain, calls } = fakeChain(1); // already Funded onchain
    const q = memoryQueue();
    expect(await processOpenJob({ db: t.db, chain, queue: q.queue }, id)).toBe("already_open");
    expect(calls).toHaveLength(0);
    const [job] = await t.db.select().from(schema.jobs).where(eq(schema.jobs.id, id));
    expect(job?.status).toBe("FUNDED");
    expect(job?.commitDeadline?.getTime()).toBe(1_900_000_000_000);
  });

  it("never opens an unpaid job", async () => {
    const id = await paidJob({ paid: false });
    const { chain, calls } = fakeChain();
    expect(await processOpenJob({ db: t.db, chain, queue: memoryQueue().queue }, id)).toBe("skipped");
    expect(calls).toHaveLength(0);
  });
});

// ---------------------------------------------------- against the real contract

const OUT = new URL("../../../packages/contracts/out/", import.meta.url);
const ANVIL = new URL("../../../packages/contracts/node_modules/.bin/anvil", import.meta.url).pathname;
const haveArtifacts = existsSync(new URL("KetryxJobs.sol/KetryxJobs.json", OUT)) && existsSync(ANVIL);
const artifact = (file: string, name: string) => {
  const j = JSON.parse(readFileSync(new URL(`${file}/${name}.json`, OUT), "utf8")) as { abi: Abi; bytecode: { object: Hex } };
  return { abi: j.abi, bytecode: j.bytecode.object };
};

describe.skipIf(!haveArtifacts)("processOpenJob on Anvil (run `forge build` first)", () => {
  const PORT = 8547;
  const RPC = `http://127.0.0.1:${PORT}`;
  const TAG = "ketryx_worker_test";
  let anvil: ChildProcess;
  let jobsAddress: Address;
  const operatorPk = generatePrivateKey();

  beforeAll(async () => {
    anvil = spawn(ANVIL, ["--chain-id", String(CELO_MAINNET), "--port", String(PORT), "--silent"], { stdio: "ignore" });
    const client = publicClientFor(CELO_MAINNET, RPC);
    for (let i = 0; ; i++) {
      try {
        await client.getBlockNumber();
        break;
      } catch {
        if (i > 50) throw new Error("anvil did not start");
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    const operator = taggedWalletClient({ chainId: CELO_MAINNET, privateKey: operatorPk, tag: TAG, rpcUrl: RPC });
    await client.request({ method: "anvil_setBalance" as never, params: [operator.account.address, "0x56BC75E2D63100000"] as never });
    const deploy = async (a: ReturnType<typeof artifact>, args: readonly unknown[] = []) => {
      const hash = await deployTagged(operator, { ...a, args });
      return (await client.waitForTransactionReceipt({ hash })).contractAddress!;
    };
    const registry = await deploy(artifact("Mocks.sol", "MockSelfRegistry"));
    const cngn = await deploy(artifact("Mocks.sol", "MockCNGN"));
    const a = operator.account.address;
    jobsAddress = await deploy(artifact("KetryxJobs.sol", "KetryxJobs"), [a, a, cngn, registry, a]);
  }, 60_000);

  afterAll(() => {
    anvil?.kill("SIGTERM");
  });

  it("records the job on KetryxJobs with a tagged transaction, and a retry recovers without resending", async () => {
    const id = await paidJob();
    const chain = ketryxJobsClient({ chainId: CELO_MAINNET, rpcUrl: RPC, operatorPk, tag: TAG, address: jobsAddress });
    const q = memoryQueue();
    expect(await processOpenJob({ db: t.db, chain, queue: q.queue }, id)).toBe("opened");

    const client = publicClientFor(CELO_MAINNET, RPC);
    const onchain = await client.readContract({ address: jobsAddress, abi: ketryxJobsAbi, functionName: "getJob", args: [id as Hex] });
    const [job] = await t.db.select().from(schema.jobs).where(eq(schema.jobs.id, id));
    expect(onchain.status).toBe(1); // Funded
    expect(onchain.paymentTx).toBe(job!.paymentTx);
    expect(onchain.seedCommit).toBe(job!.seedCommit);
    expect(onchain.requester.toLowerCase()).toBe(payer);
    expect((await verifyTx({ client, hash: job!.openedTx as Hex }))?.codes).toEqual([TAG]);

    // Simulate a crash after the tx landed: the DB still says CREATED.
    await t.db.update(schema.jobs).set({ status: "CREATED" }).where(eq(schema.jobs.id, id));
    expect(await processOpenJob({ db: t.db, chain, queue: q.queue }, id)).toBe("already_open");
  }, 60_000);
});
