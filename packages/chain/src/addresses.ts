import type { Address } from "viem";

export const CELO_MAINNET = 42220;
export const CELO_SEPOLIA = 11142220;
export type SupportedChainId = typeof CELO_MAINNET | typeof CELO_SEPOLIA;

export interface ChainAddresses {
  usdt?: Address;
  cngn?: Address;
  selfRegistry: Address;
  selfReputation: Address;
  erc8004Identity: Address;
  erc8004Reputation: Address;
  textileReactor?: Address;
  /** USDC fee-currency adapter for paying gas in USDC. */
  usdcFeeAdapter?: Address;
}

/** Confirmed against sponsor docs on 27–28 Nov 2026 (SPEC §11). */
export const ADDRESSES: Record<SupportedChainId, ChainAddresses> = {
  [CELO_MAINNET]: {
    usdt: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",
    cngn: "0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f",
    selfRegistry: "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944",
    selfReputation: "0x69Da18CF4Ac27121FD99cEB06e38c3DC78F363f4",
    erc8004Identity: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
    erc8004Reputation: "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63",
    textileReactor: "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3",
    usdcFeeAdapter: "0x2F25deB3848C207fc8E0c34035B3Ba7fC157602B",
  },
  [CELO_SEPOLIA]: {
    selfRegistry: "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379",
    selfReputation: "0x3Bb0A898C1C0918763afC22ff624131b8F420CC2",
    erc8004Identity: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
    erc8004Reputation: "0x8004B663056A597Dffe9eCcC1965A193B7388713",
  },
};

export function addressesFor(chainId: number): ChainAddresses {
  const a = ADDRESSES[chainId as SupportedChainId];
  if (!a) throw new Error(`Unsupported chain ${chainId}`);
  return a;
}
