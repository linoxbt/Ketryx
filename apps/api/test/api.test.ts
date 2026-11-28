import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { registerExactEvmScheme } from "@x402/evm/exact/client";
import type { FacilitatorClient } from "@x402/core/server";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { geohashEncode, unsealCheck } from "./helpers.js";
import { X402_ASSETS } from "@ketryx/chain";
import { memoryQueue, schema } from "@ketryx/server";
import { createTestDb } from "@ketryx/server/testing";
import { createApp } from "../src/app.js";
import { cachedVerifier, type RequesterVerifier } from "../src/requester.js";
import { sessionMessage } from "../src/session.js";

const TREASURY = "0x00000000000000000000000000000000000071ea";
const TARGET = { lat: 6.6018, lng: 3.3515, name: "Ade Phones, Computer Village" }; // Ikeja, Lagos
const KEK = randomBytes(32).toString("hex");

let t: Awaited<ReturnType<typeof createTestDb>>;
let q: ReturnType<typeof memoryQueue>;
let app: ReturnType<typeof createApp>;

// ------------------------------------------------------------ fakes

/** Facilitator stand-in: records what it was asked to verify/settle. */
const facilitatorCalls: Array<{ op: "verify" | "settle"; requirements: PaymentRequirements; payload: PaymentPayload }> = [];
let settleSucceeds = true;
const payerOf = (p: PaymentPayload) =>
  ((p.payload as { authorization?: { from?: string } }).authorization?.from ?? "").toLowerCase();
const facilitator: FacilitatorClient = {
  verify: async (payload, requirements) => {
    facilitatorCalls.push({ op: "verify", requirements, payload });
    return { isValid: true, payer: payerOf(payload) };
  },
  settle: async (payload, requirements) => {
    facilitatorCalls.push({ op: "settle", requirements, payload });
    return settleSucceeds
      ? { success: true, transaction: `0x${randomBytes(32).toString("hex")}`, network: requirements.network, payer: payerOf(payload), amount: requirements.amount }
      : { success: false, errorReason: "insufficient_funds", transaction: "", network: requirements.network };
  },
  getSupported: async () => ({ kinds: [{ x402Version: 2, scheme: "exact", network: "eip155:42220" }], extensions: [], signers: {} }),
};

/** Self verifier stand-in: signature "good:<nullifier>" is a fresh Self agent. */
let verifierCalls = 0;
const fakeSelf: RequesterVerifier = {
  verify: async ({ signature }) => {
    verifierCalls++;
    const [kind, n] = signature.split(":");
    return kind === "good"
      ? { valid: true, agentId: 4242n, agentAddress: "0x00000000000000000000000000000000000a6e47", nullifier: BigInt(n ?? 1), proofExpiresAt: new Date(Date.now() + 86_400_000) }
      : { valid: false, agentId: 0n, agentAddress: "0x0", nullifier: 0n, error: "bad signature" };
  },
};

// ---------------------------------------------------------- helpers

function payingFetch(account: PrivateKeyAccount, headers: Record<string, string> = {}) {
  const client = new x402Client();
  registerExactEvmScheme(client, { signer: account });
  client.setSpendControls({ maxAmountPerPayment: "$25" });
  const base = (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    for (const [k, v] of Object.entries(headers)) req.headers.set(k, v);
    return app.fetch(req);
  };
  return wrapFetchWithPayment(base as typeof fetch, client);
}

const order = (type = "SHOP_EXISTS", extra: Record<string, unknown> = {}) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ type, target: TARGET, ...extra }),
});

async function addWitnesses(n: number, near = TARGET) {
  for (let i = 0; i < n; i++) {
    await t.db.insert(schema.witnesses).values({
      tgUserId: BigInt(1000 + i + Math.floor(Math.random() * 1e9)),
      payoutAddress: privateKeyToAccount(generatePrivateKey()).address,
      selfAgentId: String(100 + i + Math.floor(Math.random() * 1e9)),
      nullifier: String(9000 + i + Math.floor(Math.random() * 1e9)),
      proofExpiresAt: new Date(Date.now() + 30 * 86_400_000),
      zones: [geohashEncode(near, 6)],
      status: "ACTIVE",
    });
  }
}

beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t?.drop();
});
beforeEach(async () => {
  await t.db.execute(sql`truncate jobs, requesters, witnesses cascade`);
  q = memoryQueue();
  facilitatorCalls.length = 0;
  settleSucceeds = true;
  verifierCalls = 0;
  app = createApp({
    db: t.db,
    queue: q.queue,
    facilitator,
    verifier: cachedVerifier(fakeSelf),
    config: {
      TREASURY_ADDRESS: TREASURY,
      KEY_ENCRYPTION_KEY: KEK,
      SESSION_SECRET: "s".repeat(40),
      PUBLIC_API_URL: "https://api.ketryx.test",
      PUBLIC_WEB_URL: "https://ketryx.test",
      KETRYX_AGENT_ID: "77",
      REQUIRE_COVERAGE: true,
    },
  });
});

// ------------------------------------------------------------ tests

describe("public endpoints", () => {
  it("health, agent card with ERC-8004 registration, stats", async () => {
    expect((await app.request("/health")).status).toBe(200);
    const card = (await (await app.request("/.well-known/agent-card.json")).json()) as Record<string, unknown>;
    expect(card.name).toBe("Ketryx");
    expect(card.x402Support).toBe(true);
    expect(card.registrations).toEqual([
      { agentId: 77, agentRegistry: "eip155:42220:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" },
    ]);
    expect(await (await app.request("/v1/stats")).json()).toMatchObject({ paidJobs: 0, completedJobs: 0 });
  });
});

describe("quote", () => {
  it("reports price, coverage and the caller's tier", async () => {
    let r = (await (await app.request(`/v1/quote?type=SHOP_EXISTS&lat=${TARGET.lat}&lng=${TARGET.lng}`)).json()) as any;
    expect(r.price).toMatchObject({ usdt: "5", asset: X402_ASSETS.USDT.asset, network: "eip155:42220" });
    expect(r.coverage).toEqual({ eligibleWitnesses: 0, required: 4, ok: false });
    expect(r.orderable).toBe(false);
    expect(r.reason).toBe("no_coverage");

    await addWitnesses(4);
    r = (await (await app.request(`/v1/quote?type=SHOP_EXISTS&lat=${TARGET.lat}&lng=${TARGET.lng}`)).json()) as any;
    expect(r.coverage.ok).toBe(true);
    expect(r.orderable).toBe(true);
    expect(r.tier).toBe("unverified_agent");
  });

  it("witnesses far away don't count", async () => {
    await addWitnesses(6, { lat: 8.4939, lng: 8.5157, name: "Lafia" });
    const r = (await (await app.request(`/v1/quote?type=SHOP_EXISTS&lat=${TARGET.lat}&lng=${TARGET.lng}`)).json()) as any;
    expect(r.coverage.eligibleWitnesses).toBe(0);
  });

  it("tells an unverified agent BUILD_STAGE needs Self", async () => {
    await addWitnesses(6);
    const r = (await (await app.request(`/v1/quote?type=BUILD_STAGE&lat=${TARGET.lat}&lng=${TARGET.lng}`)).json()) as any;
    expect(r).toMatchObject({ orderable: false, reason: "job_type_not_allowed", tier: "unverified_agent" });
  });

  it("rejects bad queries", async () => {
    expect((await app.request("/v1/quote?type=KYC&lat=1&lng=1")).status).toBe(400);
  });
});

describe("POST /v1/jobs over x402", () => {
  it("an unpaid request gets a 402 for the job type's price in explicit USD₮", async () => {
    await addWitnesses(4);
    const res = await app.request("/v1/jobs", order());
    expect(res.status).toBe(402);
    const required = JSON.parse(Buffer.from(res.headers.get("payment-required")!, "base64").toString()) as {
      accepts: PaymentRequirements[];
    };
    expect((required as unknown as { resource: { url: string } }).resource.url).toBe("https://api.ketryx.test/v1/jobs");
    expect(required.accepts[0]).toMatchObject({
      scheme: "exact",
      network: "eip155:42220",
      asset: X402_ASSETS.USDT.asset,
      amount: "5000000",
      payTo: TREASURY,
      extra: { name: "Tether USD", version: "1" },
    });
    const [job] = await t.db.select().from(schema.jobs);
    expect(job).toBeUndefined();
  });

  it("an unverified agent pays $5 for SHOP_EXISTS; the job is paid only after settlement and queued for openJob", async () => {
    await addWitnesses(4);
    const account = privateKeyToAccount(generatePrivateKey());
    const res = await payingFetch(account)("http://api.test/v1/jobs", order());
    expect(res.status).toBe(201);
    const body = (await res.json()) as { jobId: string; accessToken: string; tier: string };
    expect(body.tier).toBe("unverified_agent");
    expect(res.headers.get("payment-response")).toBeTruthy();

    const settle = facilitatorCalls.find((c) => c.op === "settle")!;
    expect(settle.requirements.amount).toBe("5000000");
    expect(payerOf(settle.payload)).toBe(account.address.toLowerCase());

    const [job] = await t.db.select().from(schema.jobs).where(eq(schema.jobs.id, body.jobId));
    expect(job).toMatchObject({ status: "CREATED", payer: account.address.toLowerCase(), limitKey: `wallet:${account.address.toLowerCase()}` });
    expect(job!.paymentTx).toMatch(/^0x[0-9a-f]{64}$/);
    expect(job!.paidAt).toBeInstanceOf(Date);
    expect(unsealCheck(job!.serverSeedEnc, KEK, job!.id, job!.seedCommit)).toBe(true);
    expect(q.sent).toEqual([{ name: "open-job", data: { jobId: body.jobId }, opts: { singletonKey: body.jobId } }]);

    const [requester] = await t.db.select().from(schema.requesters);
    expect(requester?.wallet).toBe(account.address.toLowerCase());
    const audits = await t.db.select().from(schema.auditLog).where(eq(schema.auditLog.ref, body.jobId));
    expect(audits.map((a) => a.action)).toContain("job.paid");
  });

  it("refuses BUILD_STAGE to an unverified agent before asking for payment", async () => {
    await addWitnesses(6);
    const res = await payingFetch(privateKeyToAccount(generatePrivateKey()))("http://api.test/v1/jobs", order("BUILD_STAGE"));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "job_type_not_allowed", tier: "unverified_agent" });
    expect(facilitatorCalls).toHaveLength(0);
  });

  it("serves a Self-verified agent BUILD_STAGE at $20 and survives the x402 retry of the same signed request", async () => {
    await addWitnesses(6);
    const res = await payingFetch(privateKeyToAccount(generatePrivateKey()), {
      "x-self-agent-signature": "good:31337",
      "x-self-agent-timestamp": String(Date.now()),
      "x-self-agent-address": "0x00000000000000000000000000000000000a6e47",
    })("http://api.test/v1/jobs", order("BUILD_STAGE", { target: { ...TARGET, claim: "lintel" } }));
    expect(res.status).toBe(201);
    expect(((await res.json()) as { tier: string }).tier).toBe("self_verified_agent");
    expect(facilitatorCalls.find((c) => c.op === "settle")!.requirements.amount).toBe("20000000");
    expect(verifierCalls).toBe(1); // second (paid) request hit the signature cache

    const [job] = await t.db.select().from(schema.jobs);
    expect(job).toMatchObject({ tier: "self_verified_agent", requesterNullifier: "31337", limitKey: "nullifier:31337", type: "BUILD_STAGE" });
  });

  it("rejects a bad Self signature instead of silently downgrading", async () => {
    await addWitnesses(4);
    const res = await app.request("/v1/jobs", { ...order(), headers: { "content-type": "application/json", "x-self-agent-signature": "bad", "x-self-agent-timestamp": "1" } });
    expect(res.status).toBe(401);
  });

  it("refuses orders without enough nearby witnesses (no charge)", async () => {
    await addWitnesses(3); // SHOP_EXISTS needs a pool of 4
    const res = await payingFetch(privateKeyToAccount(generatePrivateKey()))("http://api.test/v1/jobs", order());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "no_coverage", eligibleWitnesses: 3, required: 4 });
    expect(facilitatorCalls).toHaveLength(0);
  });

  it("limits an unverified wallet to 2 paid jobs a day, refusing the third before payment", async () => {
    await addWitnesses(4);
    const pay = payingFetch(privateKeyToAccount(generatePrivateKey()));
    expect((await pay("http://api.test/v1/jobs", order())).status).toBe(201);
    expect((await pay("http://api.test/v1/jobs", order())).status).toBe(201);
    const settlesBefore = facilitatorCalls.filter((c) => c.op === "settle").length;
    const third = await pay("http://api.test/v1/jobs", order());
    expect(third.status).toBe(429);
    expect(facilitatorCalls.filter((c) => c.op === "settle")).toHaveLength(settlesBefore);
  });

  it("a failed settlement leaves the job unpaid and nothing queued", async () => {
    await addWitnesses(4);
    settleSucceeds = false;
    const res = await payingFetch(privateKeyToAccount(generatePrivateKey()))("http://api.test/v1/jobs", order());
    expect(res.status).toBe(402);
    const [job] = await t.db.select().from(schema.jobs);
    expect(job?.paymentTx ?? null).toBeNull();
    expect(q.sent).toHaveLength(0);
  });

  it("rejects invalid orders with 400", async () => {
    const res = await app.request("/v1/jobs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "SHOP_EXISTS", target: { lat: 999 } }) });
    expect(res.status).toBe(400);
  });

  it("refuses webhooks to unverified agents", async () => {
    await addWitnesses(4);
    const res = await app.request("/v1/jobs", order("SHOP_EXISTS", { webhookUrl: "https://agent.example/hook" }));
    expect(res.status).toBe(403);
  });
});

describe("reading a job", () => {
  it("needs the access token; the report isn't ready before a verdict", async () => {
    await addWitnesses(4);
    const res = await payingFetch(privateKeyToAccount(generatePrivateKey()))("http://api.test/v1/jobs", order());
    const { jobId, accessToken } = (await res.json()) as { jobId: string; accessToken: string };

    const view = (await (await app.request(`/v1/jobs/${jobId}?k=${accessToken}`)).json()) as any;
    expect(view).toMatchObject({ jobId, type: "SHOP_EXISTS", status: "CREATED", paid: true, price: { usdt: "5" } });
    expect(view.chain.payment.url).toMatch(/^https:\/\/celoscan.io\/tx\/0x/);
    expect(view.target.name).toBe(TARGET.name);

    expect((await app.request(`/v1/jobs/${jobId}?k=wrong`)).status).toBe(404);
    expect((await app.request(`/v1/jobs/${jobId}`)).status).toBe(404);
    const header = await app.request(`/v1/jobs/${jobId}`, { headers: { "x-ketryx-access-token": accessToken } });
    expect(header.status).toBe(200);

    const report = await app.request(`/v1/jobs/${jobId}/report?k=${accessToken}`);
    expect(report.status).toBe(409);
    expect(((await (await app.request("/v1/stats")).json()) as any).paidJobs).toBe(1);
  });
});

describe("human sessions (web / MiniPay)", () => {
  it("a signed session gives the human tier", async () => {
    await addWitnesses(6);
    const account = privateKeyToAccount(generatePrivateKey());
    const issuedAt = new Date().toISOString();
    const signature = await account.signMessage({ message: sessionMessage(account.address, issuedAt) });
    const s = await app.request("/v1/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: account.address, issuedAt, signature }) });
    expect(s.status).toBe(200);
    const { token } = (await s.json()) as { token: string };

    const r = (await (await app.request(`/v1/quote?type=BUILD_STAGE&lat=${TARGET.lat}&lng=${TARGET.lng}`, { headers: { authorization: `Bearer ${token}` } })).json()) as any;
    expect(r).toMatchObject({ tier: "human", orderable: true, tierLimits: { jobsPerDay: 5 } });

    const forged = await app.request("/v1/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: privateKeyToAccount(generatePrivateKey()).address, issuedAt, signature }) });
    expect(forged.status).toBe(401);
    const tampered = await app.request("/v1/quote?type=SHOP_EXISTS&lat=1&lng=1", { headers: { authorization: `Bearer ${token}x` } });
    expect(tampered.status).toBe(401);
  });
});
