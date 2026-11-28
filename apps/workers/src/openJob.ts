import { and, eq } from "drizzle-orm";
import type { Address, Hex } from "viem";
import { JOB_CATALOGUE, jobDeadlines, type JobType } from "@ketryx/core";
import { audit, schema, type Db, type JobQueue } from "@ketryx/server";
import type { KetryxJobsClient } from "./chain.js";

const { jobs } = schema;

export type OpenJobOutcome = "opened" | "already_open" | "skipped";

/**
 * open-job queue (SPEC §6.1 CREATED → FUNDED): records a paid job on KetryxJobs,
 * then queues the witness draw. Safe to retry: if a previous attempt's transaction
 * landed but wasn't recorded, it reads the job back from the chain instead of
 * sending again (the contract would reject a duplicate anyway).
 */
export async function processOpenJob(
  deps: { db: Db; chain: KetryxJobsClient; queue: JobQueue; now?: () => Date },
  jobId: string,
): Promise<OpenJobOutcome> {
  const now = deps.now?.() ?? new Date();
  const [job] = await deps.db.select().from(jobs).where(eq(jobs.id, jobId));
  if (!job) {
    console.warn(`[open-job] unknown job ${jobId}`);
    return "skipped";
  }
  if (job.status !== "CREATED" || !job.paymentTx || !job.payer) return "skipped";

  const id = job.id as Hex;
  let openedTx: Hex | null = null;
  let commitDeadline: Date;
  let revealDeadline: Date;

  const onchain = await deps.chain.readJob(id);
  if (onchain.status === 0) {
    const d = jobDeadlines(JOB_CATALOGUE[job.type as JobType], now);
    commitDeadline = d.commitDeadline;
    revealDeadline = d.revealDeadline;
    openedTx = await deps.chain.openJob({
      jobId: id,
      specHash: job.specHash as Hex,
      requester: job.payer as Address,
      feeUsdt: job.feeUsdt,
      paymentTx: job.paymentTx as Hex,
      maxWitnesses: job.maxWitnesses,
      commitDeadline: BigInt(Math.floor(commitDeadline.getTime() / 1000)),
      revealDeadline: BigInt(Math.floor(revealDeadline.getTime() / 1000)),
      seedCommit: job.seedCommit as Hex,
    });
  } else {
    commitDeadline = new Date(Number(onchain.commitDeadline) * 1000);
    revealDeadline = new Date(Number(onchain.revealDeadline) * 1000);
  }

  const updated = await deps.db
    .update(jobs)
    .set({ status: "FUNDED", openedTx: openedTx ?? job.openedTx, commitDeadline, revealDeadline, updatedAt: now })
    .where(and(eq(jobs.id, job.id), eq(jobs.status, "CREATED")))
    .returning({ id: jobs.id });
  if (updated.length === 0) return "skipped";

  await audit(deps.db, {
    actor: "operator",
    action: openedTx ? "job.opened" : "job.opened.recovered",
    ref: job.id,
    txHash: openedTx ?? undefined,
    data: { commitDeadline, revealDeadline, paymentTx: job.paymentTx },
  });
  await deps.queue.send("draw", { jobId: job.id }, { singletonKey: job.id });
  return openedTx ? "opened" : "already_open";
}
