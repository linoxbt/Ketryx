import type { JobType } from "./jobs.js";

/** Requester tiers: Self Agent ID decides who is served and who is limited (SPEC §8.5). */
export type RequesterTier = "self_verified_agent" | "unverified_agent" | "human";

export interface TierPolicy {
  tier: RequesterTier;
  allowedJobTypes: readonly JobType[] | "all";
  jobsPerDay: number;
  /** What the daily cap is counted against. */
  limitKey: "nullifier" | "wallet";
  webhooks: boolean;
  priorityDraw: boolean;
}

export const TIER_POLICIES: Record<RequesterTier, TierPolicy> = {
  self_verified_agent: {
    tier: "self_verified_agent",
    allowedJobTypes: "all",
    jobsPerDay: 20,
    limitKey: "nullifier",
    webhooks: true,
    priorityDraw: true,
  },
  unverified_agent: {
    tier: "unverified_agent",
    allowedJobTypes: ["SHOP_EXISTS"],
    jobsPerDay: 2,
    limitKey: "wallet",
    webhooks: false,
    priorityDraw: false,
  },
  human: {
    tier: "human",
    allowedJobTypes: "all",
    jobsPerDay: 5,
    limitKey: "wallet",
    webhooks: false,
    priorityDraw: false,
  },
};

export interface TierInput {
  /** Requests from the web or MiniPay page carry a wallet-signed session. */
  kind: "agent" | "human";
  /** True when Self Agent ID headers verified AND isProofFresh. */
  selfVerified: boolean;
}

export function resolveTier({ kind, selfVerified }: TierInput): RequesterTier {
  if (selfVerified) return "self_verified_agent";
  return kind === "human" ? "human" : "unverified_agent";
}

export type OrderDecision = { ok: true } | { ok: false; reason: "job_type_not_allowed" | "daily_limit_reached" };

export function canOrder(tier: RequesterTier, jobType: JobType, jobsToday: number): OrderDecision {
  const p = TIER_POLICIES[tier];
  if (p.allowedJobTypes !== "all" && !p.allowedJobTypes.includes(jobType)) {
    return { ok: false, reason: "job_type_not_allowed" };
  }
  if (jobsToday >= p.jobsPerDay) return { ok: false, reason: "daily_limit_reached" };
  return { ok: true };
}
