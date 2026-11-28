import { z } from "zod";

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "expected an EVM address");
const hex32 = z.string().regex(/^(0x)?[0-9a-fA-F]{64}$/, "expected 32 bytes of hex");

const ApiEnv = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().default(8787),
  /** Where x402 payments settle (SPEC §7: the contract never holds USD₮). */
  TREASURY_ADDRESS: address,
  X402_FACILITATOR: z.url().default("https://api.x402.celo.org"),
  X402_API_KEY: z.string().optional(),
  KEY_ENCRYPTION_KEY: hex32,
  /** HMAC secret for human (web / MiniPay) requester sessions. */
  SESSION_SECRET: z.string().min(32),
  PUBLIC_API_URL: z.url().default("https://api.ketryx.xyz"),
  PUBLIC_WEB_URL: z.url().default("https://ketryx.xyz"),
  KETRYX_AGENT_ID: z.string().regex(/^\d+$/).optional(),
  SELF_NETWORK: z.enum(["mainnet", "testnet"]).default("mainnet"),
  CELO_RPC: z.url().optional(),
  /** Refuse orders without enough nearby witnesses (SPEC §6.2). Only turn off for local smoke tests. */
  REQUIRE_COVERAGE: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
});

export type ApiConfig = z.infer<typeof ApiEnv>;

export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const parsed = ApiEnv.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid API configuration:\n${issues}`);
  }
  return parsed.data;
}
