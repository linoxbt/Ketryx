import { readFileSync } from "node:fs";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { eq, sql } from "drizzle-orm";
import type { FacilitatorClient } from "@x402/core/server";
import { CreateJobSchema, QuoteQuerySchema, TIER_POLICIES, canOrder, type CreateJobInput } from "@ketryx/core";
import { addressesFor, CELO_MAINNET } from "@ketryx/chain";
import { schema, type Db, type JobQueue } from "@ketryx/server";
import type { ApiConfig } from "./config.js";
import {
  createJob,
  eligibleWitnessCount,
  findJobWithToken,
  jobView,
  limitKeyFor,
  markPaid,
  paidJobsToday,
  quote,
  requiredPool,
  stats,
} from "./jobs.js";
import { JOB_ID_HEADER, jobPaymentMiddleware } from "./payments.js";
import { identifyRequester, payerFromPaymentHeader, type Requester, type RequesterVerifier } from "./requester.js";
import { issueSession } from "./session.js";

export interface AppDeps {
  db: Db;
  queue: JobQueue;
  config: Pick<
    ApiConfig,
    "TREASURY_ADDRESS" | "KEY_ENCRYPTION_KEY" | "SESSION_SECRET" | "PUBLIC_API_URL" | "PUBLIC_WEB_URL" | "KETRYX_AGENT_ID" | "REQUIRE_COVERAGE"
  >;
  facilitator: FacilitatorClient;
  verifier: RequesterVerifier;
  now?: () => Date;
}

type Env = { Variables: { order: { input: CreateJobInput; requester: Requester; payer?: string } } };

const AGENT_CARD = JSON.parse(readFileSync(new URL("../../../agent-card.json", import.meta.url), "utf8")) as Record<
  string,
  unknown
>;

export function createApp(deps: AppDeps) {
  const now = deps.now ?? (() => new Date());
  const app = new Hono<Env>();

  app.use(
    "*",
    cors({
      origin: [deps.config.PUBLIC_WEB_URL, "http://localhost:5173"],
      allowHeaders: [
        "content-type",
        "authorization",
        "payment-signature",
        "x-payment",
        "x-ketryx-access-token",
        "x-self-agent-signature",
        "x-self-agent-timestamp",
        "x-self-agent-address",
      ],
      exposeHeaders: ["payment-required", "payment-response", "x-payment-response", JOB_ID_HEADER],
    }),
  );

  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "internal_error" }, 500);
  });

  const identify = async (c: Context) =>
    identifyRequester(c, { verifier: deps.verifier, sessionSecret: deps.config.SESSION_SECRET, now: now() });

  // ------------------------------------------------------------- public

  app.get("/health", async (c) => {
    await deps.db.execute(sql`select 1`);
    return c.json({ ok: true, time: now().toISOString() });
  });

  app.get("/.well-known/agent-card.json", (c) => {
    const agentId = deps.config.KETRYX_AGENT_ID;
    const registry = addressesFor(CELO_MAINNET).erc8004Identity;
    return c.json({
      ...AGENT_CARD,
      registrations: agentId ? [{ agentId: Number(agentId), agentRegistry: `eip155:${CELO_MAINNET}:${registry}` }] : [],
    });
  });

  app.get("/v1/stats", async (c) => c.json(await stats(deps.db)));

  app.post("/v1/session", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { address?: string; issuedAt?: string; signature?: string } | null;
    if (!body?.address || !body.issuedAt || !body.signature) return c.json({ error: "address, issuedAt and signature are required" }, 400);
    const r = await issueSession(
      { address: body.address, issuedAt: body.issuedAt, signature: body.signature },
      deps.config.SESSION_SECRET,
      now(),
    );
    if ("error" in r) return c.json({ error: r.error }, 401);
    return c.json({ token: r.token, address: r.address, expiresAt: r.expiresAt.toISOString() });
  });

  app.get("/v1/quote", async (c) => {
    const q = QuoteQuerySchema.safeParse(c.req.query());
    if (!q.success) return c.json({ error: "invalid_query", issues: q.error.issues }, 400);
    const who = await identify(c);
    if (!who.ok) return c.json({ error: who.error }, who.status);
    return c.json(
      await quote(deps.db, { ...q.data, requester: who.requester, now: now(), requireCoverage: deps.config.REQUIRE_COVERAGE }),
    );
  });

  // -------------------------------------------------------- paid order

  /**
   * Runs before x402: everything that could refuse the order is checked here, so a
   * requester is never charged for a job Ketryx won't run.
   */
  app.post("/v1/jobs", async (c, next) => {
    const parsed = CreateJobSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "invalid_order", issues: parsed.error.issues }, 400);
    const input = parsed.data;

    const who = await identify(c);
    if (!who.ok) return c.json({ error: who.error }, who.status);
    const requester = who.requester;
    const payer = payerFromPaymentHeader(c.req.header("payment-signature") ?? c.req.header("x-payment"));

    const key = limitKeyFor(requester, payer);
    const today = key ? await paidJobsToday(deps.db, key, now()) : 0;
    const decision = canOrder(requester.tier, input.type, today);
    if (!decision.ok) {
      const policy = TIER_POLICIES[requester.tier];
      return c.json(
        {
          error: decision.reason,
          tier: requester.tier,
          allowedJobTypes: policy.allowedJobTypes,
          jobsPerDay: policy.jobsPerDay,
          hint:
            requester.tier === "unverified_agent"
              ? "Sign requests with a Self Agent ID (x-self-agent-* headers) for every job type and higher limits."
              : undefined,
        },
        decision.reason === "daily_limit_reached" ? 429 : 403,
      );
    }

    if (deps.config.REQUIRE_COVERAGE) {
      const eligible = await eligibleWitnessCount(deps.db, input.target, now());
      const required = requiredPool(input.type);
      if (eligible < required) {
        return c.json({ error: "no_coverage", eligibleWitnesses: eligible, required }, 409);
      }
    }

    if (input.webhookUrl && !TIER_POLICIES[requester.tier].webhooks) {
      return c.json({ error: "webhooks_not_available_for_tier", tier: requester.tier }, 403);
    }

    c.set("order", { input, requester, payer });
    await next();
  });

  app.use(
    "/v1/jobs",
    jobPaymentMiddleware({
      facilitator: deps.facilitator,
      payTo: deps.config.TREASURY_ADDRESS,
      resourceUrl: `${deps.config.PUBLIC_API_URL}/v1/jobs`,
      onSettled: async (s) => {
        await markPaid(deps.db, deps.queue, s, now());
      },
    }),
  );

  app.post("/v1/jobs", async (c) => {
    const { input, requester, payer } = c.get("order");
    const { jobId, accessToken, spec } = await createJob(deps.db, {
      order: input,
      requester,
      payer,
      keyEncryptionKey: deps.config.KEY_ENCRYPTION_KEY,
    });
    c.header(JOB_ID_HEADER, jobId);
    const base = deps.config.PUBLIC_API_URL;
    return c.json(
      {
        jobId,
        accessToken,
        status: "CREATED",
        note: "Keep accessToken: it is shown once and is required to read the job and its report.",
        tier: requester.tier,
        type: spec.type,
        statusUrl: `${base}/v1/jobs/${jobId}?k=${accessToken}`,
        reportUrl: `${base}/v1/jobs/${jobId}/report?k=${accessToken}`,
        webUrl: `${deps.config.PUBLIC_WEB_URL}/j/${jobId}?k=${accessToken}`,
      },
      201,
    );
  });

  // ------------------------------------------------- private job reads

  const token = (c: Context) => c.req.query("k") ?? c.req.header("x-ketryx-access-token");

  app.get("/v1/jobs/:id", async (c) => {
    const job = await findJobWithToken(deps.db, c.req.param("id"), token(c));
    if (!job) return c.json({ error: "not_found" }, 404);
    const rows = await deps.db
      .select({ agentId: schema.witnesses.selfAgentId })
      .from(schema.assignments)
      .innerJoin(schema.witnesses, eq(schema.assignments.witnessId, schema.witnesses.id))
      .where(eq(schema.assignments.jobId, job.id));
    return c.json(jobView(job, rows.map((r) => r.agentId).filter((x): x is string => x !== null)));
  });

  app.get("/v1/jobs/:id/report", async (c) => {
    const job = await findJobWithToken(deps.db, c.req.param("id"), token(c));
    if (!job) return c.json({ error: "not_found" }, 404);
    const [verdict] = await deps.db.select().from(schema.verdicts).where(eq(schema.verdicts.jobId, job.id));
    if (!verdict || !job.verdict) return c.json({ error: "not_ready", status: job.status }, 409);
    return c.json({ jobId: job.id, verdict: job.verdict, reportHash: job.reportHash, report: verdict.output });
  });

  return app;
}
