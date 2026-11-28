import { PgBoss } from "pg-boss";

/** Queue names (SPEC §8.6) and their payloads. */
export interface QueuePayloads {
  "open-job": { jobId: string };
  draw: { jobId: string };
  "invite-timeout": { assignmentId: string };
  "commit-deadline": { jobId: string };
  reveal: { jobId: string };
  score: { jobId: string };
  settle: { jobId: string };
  "proof-refresh": Record<string, never>;
}
export type QueueName = keyof QueuePayloads;
export const QUEUE_NAMES = [
  "open-job",
  "draw",
  "invite-timeout",
  "commit-deadline",
  "reveal",
  "score",
  "settle",
  "proof-refresh",
] as const satisfies readonly QueueName[];

export interface SendOptions {
  /** De-duplicates: one live job per key (we use the jobId). */
  singletonKey?: string;
  startAfter?: Date;
  retryLimit?: number;
}

/** What the API and workers depend on; pg-boss in production, an in-memory recorder in tests. */
export interface JobQueue {
  send<N extends QueueName>(name: N, data: QueuePayloads[N], opts?: SendOptions): Promise<string | null>;
}

export async function startBoss(databaseUrl: string): Promise<PgBoss> {
  const boss = new PgBoss({ connectionString: databaseUrl, schema: "pgboss" });
  boss.on("error", (err) => console.error("[pg-boss]", err));
  await boss.start();
  for (const name of QUEUE_NAMES) await boss.createQueue(name);
  return boss;
}

export function bossQueue(boss: PgBoss): JobQueue {
  return {
    send: (name, data, opts) =>
      boss.send(name, data as object, {
        retryLimit: opts?.retryLimit ?? 5,
        retryBackoff: true,
        ...(opts?.singletonKey ? { singletonKey: opts.singletonKey } : {}),
        ...(opts?.startAfter ? { startAfter: opts.startAfter } : {}),
      }),
  };
}

/** In-memory queue for tests. */
export function memoryQueue() {
  const sent: Array<{ name: QueueName; data: unknown; opts?: SendOptions }> = [];
  const queue: JobQueue = {
    send: async (name, data, opts) => {
      sent.push({ name, data, opts });
      return String(sent.length);
    },
  };
  return { queue, sent };
}
