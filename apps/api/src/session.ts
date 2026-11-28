import { createHmac, timingSafeEqual } from "node:crypto";
import { getAddress, verifyMessage, type Address, type Hex } from "viem";

/**
 * Human requester sessions (web / MiniPay, SPEC §8.5). The wallet signs a short
 * EIP-191 message; Ketryx returns an HMAC token valid for 12 hours.
 */
export const SESSION_TTL_SECONDS = 12 * 60 * 60;
const MAX_CLOCK_SKEW_MS = 5 * 60_000;

export function sessionMessage(address: Address, issuedAt: string): string {
  return ["Ketryx session", `Address: ${address.toLowerCase()}`, `Issued at: ${issuedAt}`].join("\n");
}

function mac(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export async function issueSession(
  input: { address: string; issuedAt: string; signature: string },
  secret: string,
  now: Date,
): Promise<{ token: string; address: Address; expiresAt: Date } | { error: string }> {
  let address: Address;
  try {
    address = getAddress(input.address);
  } catch {
    return { error: "invalid_address" };
  }
  const issued = Date.parse(input.issuedAt);
  if (!Number.isFinite(issued) || Math.abs(now.getTime() - issued) > MAX_CLOCK_SKEW_MS) {
    return { error: "stale_or_invalid_issued_at" };
  }
  const ok = await verifyMessage({
    address,
    message: sessionMessage(address, input.issuedAt),
    signature: input.signature as Hex,
  }).catch(() => false);
  if (!ok) return { error: "bad_signature" };

  const exp = Math.floor(now.getTime() / 1000) + SESSION_TTL_SECONDS;
  const payload = Buffer.from(JSON.stringify({ a: address.toLowerCase(), e: exp })).toString("base64url");
  return { token: `ks1.${payload}.${mac(payload, secret)}`, address, expiresAt: new Date(exp * 1000) };
}

/** Returns the lowercase wallet address for a valid, unexpired token. */
export function verifySession(token: string, secret: string, now: Date): string | null {
  const [prefix, payload, sig] = token.split(".");
  if (prefix !== "ks1" || !payload || !sig) return null;
  const expected = Buffer.from(mac(payload, secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { a, e } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { a: string; e: number };
    if (typeof a !== "string" || typeof e !== "number" || e * 1000 <= now.getTime()) return null;
    return a;
  } catch {
    return null;
  }
}
