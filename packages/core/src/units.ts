import { formatUnits, parseUnits } from "viem";

/** USD₮ and cNGN on Celo both use 6 decimals (SPEC §11.2). */
export const USDT_DECIMALS = 6;
export const CNGN_DECIMALS = 6;

/** "5.00" → 5_000_000n */
export const usdt = (amount: string): bigint => parseUnits(amount, USDT_DECIMALS);
export const formatUsdt = (amount: bigint): string => formatUnits(amount, USDT_DECIMALS);
export const formatCngn = (amount: bigint): string => formatUnits(amount, CNGN_DECIMALS);
