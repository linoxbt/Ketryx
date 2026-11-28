import type { Db } from "./db/client.js";
import { auditLog } from "./db/schema.js";

/** Appends to the audit log. Rows can't be updated or deleted (DB trigger). */
export async function audit(
  db: Db,
  entry: { actor: string; action: string; ref?: string; txHash?: string; data?: unknown },
): Promise<void> {
  await db.insert(auditLog).values({
    actor: entry.actor,
    action: entry.action,
    ref: entry.ref,
    txHash: entry.txHash,
    data: entry.data === undefined ? null : JSON.parse(JSON.stringify(entry.data, bigintReplacer)),
  });
}

export const bigintReplacer = (_k: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);
