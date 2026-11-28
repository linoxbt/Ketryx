import type { Address } from "viem";
import { addressesFor, CELO_MAINNET } from "./addresses.js";

/**
 * x402 payment assets on Celo mainnet, confirmed 28 Nov 2026 against
 * https://x402.celo.org/skill.md and the USD₮ DOMAIN_SEPARATOR onchain.
 *
 * - Never use a bare "$5" price: on Celo it resolves to USDC (SPEC §8.2).
 * - extra.name is NOT the symbol: USD₮ signs as "Tether USD".
 * - Neither token exposes version()/eip712Domain(); these values are the only source.
 * - USD₮ has an 18-decimal fee-currency adapter with the same name and symbol
 *   (0x0E2A…6f72). Pricing against it is a 10^12 error; always use the token below.
 */
export interface X402Asset {
  asset: Address;
  decimals: 6;
  extra: { name: string; version: string; assetTransferMethod?: "permit2" };
}

export const X402_ASSETS = {
  USDT: {
    asset: addressesFor(CELO_MAINNET).usdt!,
    decimals: 6,
    extra: { name: "Tether USD", version: "1" },
  },
  /** Permit2 without gas sponsoring: a first-time payer must approve Permit2 themselves. */
  CNGN: {
    asset: addressesFor(CELO_MAINNET).cngn!,
    decimals: 6,
    extra: { name: "cNGN", version: "1", assetTransferMethod: "permit2" },
  },
} as const satisfies Record<string, X402Asset>;

export const X402_NETWORK = `eip155:${CELO_MAINNET}` as const;

/** Lookalike fee-currency adapter that must never be used as a payment asset. */
export const USDT_FEE_ADAPTER: Address = "0x0E2A3e05bc9A16F5292A6170456A710cb89C6f72";

/** Payment requirement for one x402 "exact" accept entry (amount in base units). */
export function exactUsdtAccept(amount: bigint, payTo: Address) {
  if (amount <= 0n) throw new RangeError("amount must be positive");
  return {
    scheme: "exact" as const,
    network: X402_NETWORK,
    payTo,
    price: { amount: amount.toString(), asset: X402_ASSETS.USDT.asset, extra: { ...X402_ASSETS.USDT.extra } },
  };
}
