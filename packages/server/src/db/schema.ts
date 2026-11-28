/**
 * Postgres schema (SPEC §13). Columns are declared in camelCase and stored in
 * snake_case (drizzle `casing: "snake_case"`). uint256 values (agent ids,
 * nullifiers) are numeric and come back as decimal strings; token amounts in
 * 6-decimal base units are bigint.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const tz = { withTimezone: true } as const;
const createdAt = () => timestamp(tz).notNull().defaultNow();
const updatedAt = () => timestamp(tz).notNull().defaultNow();

export const witnesses = pgTable(
  "witnesses",
  {
    id: uuid().primaryKey().defaultRandom(),
    tgUserId: bigint({ mode: "bigint" }).notNull().unique(),
    payoutAddress: text().notNull(),
    selfAgentId: numeric().unique(),
    agentAddress: text(),
    /** AES-256-GCM sealed exported Self agent key (SPEC §14). */
    agentKeyEnc: text(),
    nullifier: numeric().unique(),
    proofExpiresAt: timestamp(tz),
    /** geohash-6 cells the witness opted into. */
    zones: text().array().notNull().default(sql`'{}'::text[]`),
    availability: jsonb(),
    /** PENDING (onboarding) | ACTIVE | SUSPENDED */
    status: text().notNull().default("PENDING"),
    strikes: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("witnesses_zones_gin").using("gin", t.zones), index("witnesses_status_idx").on(t.status)],
);

export const requesters = pgTable("requesters", {
  id: uuid().primaryKey().defaultRandom(),
  /** Lowercase EVM address that paid over x402. */
  wallet: text().notNull().unique(),
  selfAgentId: numeric(),
  nullifier: numeric(),
  /** agent | human */
  kind: text().notNull(),
  createdAt: createdAt(),
});

export const jobs = pgTable(
  "jobs",
  {
    /** bytes32 hex, also the onchain jobId. */
    id: text().primaryKey(),
    type: text().notNull(),
    spec: jsonb().notNull(),
    specHash: text().notNull(),
    requesterId: uuid().references(() => requesters.id),
    /** self_verified_agent | unverified_agent | human */
    tier: text().notNull(),
    /** What the daily limit is counted against: a Self nullifier or a wallet. */
    limitKey: text().notNull(),
    requesterAgentId: numeric(),
    requesterNullifier: numeric(),
    feeUsdt: bigint({ mode: "bigint" }).notNull(),
    payer: text(),
    paymentTx: text(),
    paidAt: timestamp(tz),
    accessTokenHash: text().notNull(),
    webhookUrl: text(),
    maxWitnesses: integer().notNull(),
    status: text().notNull().default("CREATED"),
    seedCommit: text().notNull(),
    serverSeedEnc: text().notNull(),
    poolHash: text(),
    commitDeadline: timestamp(tz),
    revealDeadline: timestamp(tz),
    verdict: text(),
    reportHash: text(),
    openedTx: text(),
    finalizedTx: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("jobs_payment_tx_uq").on(t.paymentTx),
    index("jobs_status_idx").on(t.status),
    index("jobs_limit_idx").on(t.limitKey, t.createdAt),
  ],
);

export const assignments = pgTable(
  "assignments",
  {
    id: uuid().primaryKey().defaultRandom(),
    jobId: text()
      .notNull()
      .references(() => jobs.id),
    witnessId: uuid()
      .notNull()
      .references(() => witnesses.id),
    rank: integer().notNull(),
    code: text().notNull(),
    /** INVITED | ACCEPTED | DECLINED | EXPIRED | ASSIGNED | COMMITTED | REVEALED | INVALID | PAID */
    state: text().notNull().default("INVITED"),
    invitedAt: timestamp(tz),
    respondedAt: timestamp(tz),
    assignTx: text(),
  },
  (t) => [uniqueIndex("assignments_job_witness_uq").on(t.jobId, t.witnessId)],
);

export const submissions = pgTable("submissions", {
  id: uuid().primaryKey().defaultRandom(),
  assignmentId: uuid()
    .notNull()
    .unique()
    .references(() => assignments.id),
  manifest: jsonb(),
  manifestHash: text(),
  saltEnc: text(),
  commitment: text(),
  commitTx: text(),
  revealTx: text(),
  valid: boolean(),
  invalidReason: text(),
  scores: jsonb(),
  createdAt: createdAt(),
});

export const photos = pgTable("photos", {
  id: uuid().primaryKey().defaultRandom(),
  submissionId: uuid()
    .notNull()
    .references(() => submissions.id),
  role: text().notNull(),
  storageKey: text().notNull(),
  sha256: text().notNull(),
  phash: text(),
  capturedAt: timestamp(tz),
  lat: real(),
  lng: real(),
  accuracyM: real(),
  exif: jsonb(),
});

export const verdicts = pgTable("verdicts", {
  jobId: text()
    .primaryKey()
    .references(() => jobs.id),
  model: text().notNull(),
  inputDigest: text().notNull(),
  output: jsonb().notNull(),
  agreement: real(),
  decidedAt: timestamp(tz).notNull().defaultNow(),
});

export const rfqs = pgTable("rfqs", {
  id: text().primaryKey(),
  jobIds: text().array().notNull(),
  claimTokenEnc: text().notNull(),
  sellAmount: bigint({ mode: "bigint" }),
  buyAmount: bigint({ mode: "bigint" }),
  status: text().notNull(),
  txHash: text(),
  filledAt: timestamp(tz),
  raw: jsonb(),
  createdAt: createdAt(),
});

export const payouts = pgTable("payouts", {
  id: uuid().primaryKey().defaultRandom(),
  jobId: text()
    .notNull()
    .references(() => jobs.id),
  witnessId: uuid()
    .notNull()
    .references(() => witnesses.id),
  cngn: bigint({ mode: "bigint" }).notNull(),
  txHash: text(),
  status: text().notNull(),
  createdAt: createdAt(),
});

export const refunds = pgTable("refunds", {
  id: uuid().primaryKey().defaultRandom(),
  jobId: text()
    .notNull()
    .references(() => jobs.id),
  toAddress: text().notNull(),
  usdt: bigint({ mode: "bigint" }).notNull(),
  txHash: text(),
  recordTx: text(),
  createdAt: createdAt(),
});

/** Append-only (a trigger rejects UPDATE and DELETE; see migrations). */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial({ mode: "bigint" }).primaryKey(),
    at: timestamp(tz).notNull().defaultNow(),
    actor: text().notNull(),
    action: text().notNull(),
    ref: text(),
    /** Transaction hash when the action sent one (checked by the attribution CI job). */
    txHash: text(),
    data: jsonb(),
  },
  (t) => [index("audit_log_ref_idx").on(t.ref)],
);

export const webhookInbox = pgTable("webhook_inbox", {
  eventId: text().primaryKey(),
  source: text().notNull(),
  receivedAt: timestamp(tz).notNull().defaultNow(),
  body: jsonb().notNull(),
  processed: boolean().notNull().default(false),
});
