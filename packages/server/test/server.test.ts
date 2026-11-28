import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { audit, bossQueue, schema, seal, startBoss, unseal } from "../src/index.js";
import { createTestDb } from "../src/testing.js";

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t?.drop();
});

describe("migrations", () => {
  it("create every SPEC §13 table", async () => {
    const rows = await t.db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    const names = rows.map((r) => r.table_name);
    for (const n of [
      "assignments",
      "audit_log",
      "jobs",
      "payouts",
      "photos",
      "refunds",
      "requesters",
      "rfqs",
      "submissions",
      "verdicts",
      "webhook_inbox",
      "witnesses",
    ])
      expect(names).toContain(n);
  });
});

describe("audit log", () => {
  it("is append-only", async () => {
    await audit(t.db, { actor: "operator", action: "test", ref: "job-1", data: { n: 1n } });
    const [row] = await t.db.select().from(schema.auditLog);
    expect(row?.data).toEqual({ n: "1" });
    // Drizzle wraps driver errors; the trigger's message is on `cause`.
    const pgError = (q: Promise<unknown>) => q.then(() => "no error", (e: Error) => String((e.cause as Error)?.message));
    expect(await pgError(t.db.execute(sql`update audit_log set action = 'x'`))).toMatch(/append-only/);
    expect(await pgError(t.db.execute(sql`delete from audit_log`))).toMatch(/append-only/);
    expect(await pgError(t.db.execute(sql`truncate audit_log`))).toMatch(/append-only/);
  });
});

describe("sealing", () => {
  const k = randomBytes(32).toString("hex");

  it("round-trips and is bound to its row", () => {
    const sealed = seal("0xsecret", k, "job-1");
    expect(sealed.startsWith("v1.")).toBe(true);
    expect(unseal(sealed, k, "job-1")).toBe("0xsecret");
    expect(() => unseal(sealed, k, "job-2")).toThrow();
    expect(() => unseal(sealed, randomBytes(32).toString("hex"), "job-1")).toThrow();
  });

  it("detects tampering and rejects bad keys", () => {
    const sealed = seal("0xsecret", k, "a");
    const flipped = `${sealed.slice(0, -2)}${sealed.at(-2) === "A" ? "B" : "A"}${sealed.at(-1)}`;
    expect(() => unseal(flipped, k, "a")).toThrow();
    expect(() => seal("x", "abcd", "a")).toThrow(/32 bytes/);
  });

  it("uses a fresh IV each time", () => {
    expect(seal("same", k, "a")).not.toBe(seal("same", k, "a"));
  });
});

describe("pg-boss", () => {
  it("delivers a job to a worker on real Postgres", async () => {
    const boss = await startBoss(t.url);
    try {
      const got = new Promise<unknown>((resolve) => {
        void boss.work("open-job", { pollingIntervalSeconds: 0.5 }, async ([job]) => resolve(job?.data));
      });
      await bossQueue(boss).send("open-job", { jobId: "0xabc" }, { singletonKey: "0xabc" });
      expect(await got).toEqual({ jobId: "0xabc" });
    } finally {
      await boss.stop({ graceful: false });
    }
  }, 30_000);
});
