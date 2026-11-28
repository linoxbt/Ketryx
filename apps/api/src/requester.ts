import type { Context } from "hono";
import { HEADERS, SelfAgentVerifier } from "@selfxyz/agent-sdk";
import { resolveTier, type RequesterTier } from "@ketryx/core";
import { verifySession } from "./session.js";

/**
 * Who is ordering, and therefore which tier applies (SPEC §8.5):
 * Self Agent ID decides which agents are served and which are limited.
 */
export interface Requester {
  tier: RequesterTier;
  kind: "agent" | "human";
  agentId?: bigint;
  agentAddress?: string;
  nullifier?: bigint;
  /** Lowercase wallet from a human session. */
  sessionWallet?: string;
}

export interface SelfVerification {
  valid: boolean;
  agentId: bigint;
  agentAddress: string;
  nullifier: bigint;
  proofExpiresAt?: Date;
  error?: string;
}

export interface RequesterVerifier {
  verify(params: { signature: string; timestamp: string; method: string; url: string; body?: string }): Promise<SelfVerification>;
}

/**
 * Production verifier. The SDK's replay protection is off because @x402/fetch
 * re-sends the identical signed request after paying; `cachedVerifier` below
 * treats a repeat of the same signature within the 5-minute max age as the
 * same logical request instead.
 */
export function selfRequesterVerifier(network: "mainnet" | "testnet", rpcUrl?: string): RequesterVerifier {
  let builder = SelfAgentVerifier.create()
    .network(network)
    .requireAge(18)
    .sybilLimit(10)
    .replayProtection(false)
    .rateLimit({ perMinute: 60 })
    .maxAge(5 * 60_000);
  if (rpcUrl) builder = builder.rpc(rpcUrl);
  const verifier = builder.build();
  return {
    verify: async (p) => {
      const r = await verifier.verify(p);
      return {
        valid: r.valid,
        agentId: r.agentId,
        agentAddress: r.agentAddress,
        nullifier: r.nullifier,
        proofExpiresAt: r.proofExpiresAt,
        error: r.error,
      };
    },
  };
}

export function cachedVerifier(inner: RequesterVerifier, ttlMs = 5 * 60_000, maxEntries = 10_000): RequesterVerifier {
  const cache = new Map<string, { at: number; result: SelfVerification }>();
  return {
    verify: async (p) => {
      const key = `${p.signature}|${p.timestamp}|${p.method}|${p.url}`;
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < ttlMs) return hit.result;
      const result = await inner.verify(p);
      if (result.valid) {
        if (cache.size >= maxEntries) cache.delete(cache.keys().next().value as string);
        cache.set(key, { at: Date.now(), result });
      }
      return result;
    },
  };
}

export type IdentifyResult = { ok: true; requester: Requester } | { ok: false; status: 401; error: string };

export async function identifyRequester(
  c: Context,
  deps: { verifier: RequesterVerifier; sessionSecret: string; now: Date },
): Promise<IdentifyResult> {
  const signature = c.req.header(HEADERS.SIGNATURE);
  if (signature) {
    const timestamp = c.req.header(HEADERS.TIMESTAMP) ?? "";
    const url = new URL(c.req.url);
    const body = ["GET", "HEAD"].includes(c.req.method) ? undefined : await c.req.text();
    const r = await deps.verifier.verify({
      signature,
      timestamp,
      method: c.req.method,
      url: url.pathname + url.search,
      body: body || undefined,
    });
    if (!r.valid) return { ok: false, status: 401, error: `self_agent_invalid: ${r.error ?? "verification failed"}` };
    if (r.proofExpiresAt && r.proofExpiresAt.getTime() <= deps.now.getTime()) {
      return { ok: false, status: 401, error: "self_agent_proof_expired" };
    }
    return {
      ok: true,
      requester: {
        tier: resolveTier({ kind: "agent", selfVerified: true }),
        kind: "agent",
        agentId: r.agentId,
        agentAddress: r.agentAddress.toLowerCase(),
        nullifier: r.nullifier,
      },
    };
  }

  const auth = c.req.header("authorization");
  if (auth?.startsWith("Bearer ks1.")) {
    const wallet = verifySession(auth.slice("Bearer ".length), deps.sessionSecret, deps.now);
    if (!wallet) return { ok: false, status: 401, error: "session_invalid_or_expired" };
    return {
      ok: true,
      requester: { tier: resolveTier({ kind: "human", selfVerified: false }), kind: "human", sessionWallet: wallet },
    };
  }

  return { ok: true, requester: { tier: resolveTier({ kind: "agent", selfVerified: false }), kind: "agent" } };
}

/** Best-effort payer from an x402 payment header (v2 PAYMENT-SIGNATURE or v1 X-PAYMENT). */
export function payerFromPaymentHeader(header: string | undefined): string | undefined {
  if (!header) return undefined;
  try {
    const decoded = JSON.parse(Buffer.from(header, "base64").toString("utf8")) as {
      payload?: { authorization?: { from?: string } };
    };
    const from = decoded.payload?.authorization?.from;
    return typeof from === "string" && /^0x[0-9a-fA-F]{40}$/.test(from) ? from.toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}
