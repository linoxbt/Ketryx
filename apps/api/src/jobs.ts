import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, count, countDistinct, eq, gte, isNotNull, sql, sum } from "drizzle-orm";
import {
  JOB_CATALOGUE,
  TIER_POLICIES,
  canOrder,
  cellsWithinRadius,
  formatUsdt,
  randomBytes32,
  seedCommit,
  specHash,
  type CreateJobInput,
  type JobType,
  type OrderDecision,
} from "@ketryx/core";
import { X402_ASSETS, X402_NETWORK } from "@ketryx/chain";
import { audit, schema, seal, type Db, type JobQueue } from "@ketryx/server";
import type { Requester } from "./requester.js";

const { jobs, requesters, witnesses, payouts, rfqs } = schema;

/** Witnesses must have opted into a zone within this distance of the target (SPEC §6.2). */
export const WITNESS_RADIUS_M = 3000;

// ------------------------------------------------------------------ coverage

export async function eligibleWitnessCount(db: Db, target: { lat: number; lng: number }, now: Date): Promise<number> {
  const cells = cellsWithinRadius(target, WITNESS_RADIUS_M);
  const [row] = await db
    .select({ n: count() })
    .from(witnesses)
    .where(
      and(
        eq(witnesses.status, "ACTIVE"),
        gte(witnesses.proofExpiresAt, now),
        sql`${witnesses.zones} && ARRAY[${sql.join(
          cells.map((c) => sql`${c}`),
          sql`, `,
        )}]::text[]`,
      ),
    );
  return row?.n ?? 0;
}

/** A draw is only meaningful with a pool at least twice the job size (SPEC §6.2). */
export const requiredPool = (type: JobType) => 2 * JOB_CATALOGUE[type].witnesses;

// --------------------------------------------------------------------- limits

export function limitKeyFor(requester: Requester, payer?: string): string | undefined {
  const policy = TIER_POLICIES[requester.tier];
  if (policy.limitKey === "nullifier") return requester.nullifier === undefined ? undefined : `nullifier:${requester.nullifier}`;
  const wallet = requester.sessionWallet ?? payer;
  return wallet ? `wallet:${wallet.toLowerCase()}` : undefined;
}

const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

export async function paidJobsToday(db: Db, limitKey: string, now: Date): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(jobs)
    .where(and(eq(jobs.limitKey, limitKey), isNotNull(jobs.paidAt), gte(jobs.createdAt, startOfUtcDay(now))));
  return row?.n ?? 0;
}

// ---------------------------------------------------------------------- quote

export async function quote(
  db: Db,
  input: { type: JobType; lat: number; lng: number; requester: Requester; now: Date; requireCoverage: boolean },
) {
  const spec = JOB_CATALOGUE[input.type];
  const eligible = await eligibleWitnessCount(db, input, input.now);
  const required = requiredPool(input.type);
  const key = limitKeyFor(input.requester);
  const today = key ? await paidJobsToday(db, key, input.now) : 0;
  const decision: OrderDecision = canOrder(input.requester.tier, input.type, today);
  const coverageOk = !input.requireCoverage || eligible >= required;
  return {
    type: spec.type,
    product: spec.product,
    question: spec.question,
    price: { usdt: formatUsdt(spec.priceUsdt), amount: spec.priceUsdt.toString(), asset: X402_ASSETS.USDT.asset, network: X402_NETWORK },
    witnesses: spec.witnesses,
    maxWitnesses: spec.maxWitnesses,
    etaMinutes: spec.targetMinutes,
    coverage: { eligibleWitnesses: eligible, required, ok: coverageOk },
    tier: input.requester.tier,
    tierLimits: { jobsPerDay: TIER_POLICIES[input.requester.tier].jobsPerDay, jobsToday: today },
    orderable: decision.ok && coverageOk,
    reason: !decision.ok ? decision.reason : coverageOk ? undefined : "no_coverage",
    note: "Agent buyers: @x402/fetch caps payments at $1 by default; raise it with setSpendControls.",
  };
}

// ------------------------------------------------------------------- creation

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createJob(
  db: Db,
  input: {
    order: CreateJobInput;
    requester: Requester;
    payer?: string;
    keyEncryptionKey: string;
  },
) {
  const spec = JOB_CATALOGUE[input.order.type];
  const jobId = randomBytes32();
  const serverSeed = randomBytes32();
  const accessToken = `kt_${randomBytes(24).toString("base64url")}`;
  const jobSpec = {
    type: input.order.type,
    target: input.order.target,
    referencePhotoUrl: input.order.referencePhotoUrl,
  };
  const limitKey = limitKeyFor(input.requester, input.payer) ?? `anon:${jobId}`;

  await db.insert(jobs).values({
    id: jobId,
    type: spec.type,
    spec: jobSpec,
    specHash: specHash(jobSpec),
    tier: input.requester.tier,
    limitKey,
    requesterAgentId: input.requester.agentId?.toString(),
    requesterNullifier: input.requester.nullifier?.toString(),
    feeUsdt: spec.priceUsdt,
    payer: input.payer,
    accessTokenHash: hashToken(accessToken),
    webhookUrl: input.order.webhookUrl,
    maxWitnesses: spec.maxWitnesses,
    status: "CREATED",
    seedCommit: seedCommit(serverSeed),
    serverSeedEnc: seal(serverSeed, input.keyEncryptionKey, jobId),
  });
  return { jobId, accessToken, spec };
}

/**
 * Called from x402's afterSettle hook, i.e. only once USD₮ has actually moved.
 * Records the payment and queues the onchain openJob. Idempotent per job.
 */
export async function markPaid(
  db: Db,
  queue: JobQueue,
  settled: { jobId: string; transaction: string; payer?: string; amount?: string; network: string },
  now: Date,
): Promise<boolean> {
  const payer = settled.payer?.toLowerCase();
  const updated = await db.transaction(async (tx) => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, settled.jobId)).for("update");
    if (!job || job.paymentTx) return false;

    let requesterId: string | undefined;
    if (payer) {
      const [r] = await tx
        .insert(requesters)
        .values({
          wallet: payer,
          kind: job.tier === "human" ? "human" : "agent",
          selfAgentId: job.requesterAgentId,
          nullifier: job.requesterNullifier,
        })
        .onConflictDoUpdate({ target: requesters.wallet, set: { wallet: payer } })
        .returning({ id: requesters.id });
      requesterId = r?.id;
    }
    // Unverified agents are limited per paying wallet; the authoritative payer is known only now.
    const limitKey = job.limitKey.startsWith("anon:") && payer ? `wallet:${payer}` : job.limitKey;
    await tx
      .update(jobs)
      .set({ paymentTx: settled.transaction, payer, paidAt: now, requesterId, limitKey, updatedAt: now })
      .where(eq(jobs.id, settled.jobId));
    return true;
  });
  if (!updated) return false;

  await audit(db, {
    actor: "x402",
    action: "job.paid",
    ref: settled.jobId,
    txHash: settled.transaction,
    data: { payer, amount: settled.amount, network: settled.network },
  });
  await queue.send("open-job", { jobId: settled.jobId }, { singletonKey: settled.jobId });
  return true;
}

// ---------------------------------------------------------------------- reads

export async function findJobWithToken(db: Db, jobId: string, token: string | undefined) {
  if (!token || !/^0x[0-9a-fA-F]{64}$/.test(jobId)) return null;
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
  if (!job) return null;
  const a = Buffer.from(job.accessTokenHash, "hex");
  const b = Buffer.from(hashToken(token), "hex");
  return a.length === b.length && timingSafeEqual(a, b) ? job : null;
}

const explorer = (tx: string | null | undefined) => (tx ? `https://celoscan.io/tx/${tx}` : null);

export function jobView(job: typeof jobs.$inferSelect, witnessAgentIds: string[] = []) {
  const spec = job.spec as { type: string; target: Record<string, unknown> };
  return {
    jobId: job.id,
    type: job.type,
    status: job.status,
    paid: job.paymentTx !== null,
    tier: job.tier,
    target: spec.target,
    price: { usdt: formatUsdt(job.feeUsdt), amount: job.feeUsdt.toString() },
    witnesses: witnessAgentIds,
    verdict: job.verdict,
    deadlines: { commit: job.commitDeadline, reveal: job.revealDeadline },
    chain: {
      payment: { tx: job.paymentTx, url: explorer(job.paymentTx) },
      openJob: { tx: job.openedTx, url: explorer(job.openedTx) },
      finalize: { tx: job.finalizedTx, url: explorer(job.finalizedTx) },
      seedCommit: job.seedCommit,
      specHash: job.specHash,
    },
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

/** Aggregate KPIs only: nothing about any specific target (SPEC §8.1, §14). */
export async function stats(db: Db) {
  const [paid] = await db
    .select({ jobs: count(), requesters: countDistinct(jobs.payer) })
    .from(jobs)
    .where(isNotNull(jobs.paidAt));
  const [done] = await db.select({ n: count() }).from(jobs).where(isNotNull(jobs.verdict));
  const [verified] = await db
    .select({ n: countDistinct(jobs.requesterNullifier) })
    .from(jobs)
    .where(and(isNotNull(jobs.paidAt), eq(jobs.tier, "self_verified_agent")));
  const [pay] = await db
    .select({ witnesses: countDistinct(payouts.witnessId), cngn: sum(payouts.cngn) })
    .from(payouts)
    .where(eq(payouts.status, "PAID"));
  const [swaps] = await db.select({ n: count() }).from(rfqs).where(eq(rfqs.status, "filled"));
  return {
    paidJobs: paid?.jobs ?? 0,
    completedJobs: done?.n ?? 0,
    distinctRequesters: paid?.requesters ?? 0,
    selfVerifiedAgentsServed: verified?.n ?? 0,
    distinctWitnessesPaid: pay?.witnesses ?? 0,
    cngnPaid: pay?.cngn ? (Number(pay.cngn) / 1e6).toFixed(2) : "0.00",
    taggedSwaps: swaps?.n ?? 0,
  };
}
