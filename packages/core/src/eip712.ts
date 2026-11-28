import { hashTypedData, pad, type Address, type Hex } from "viem";

/** EIP-712 domain for KetryxJobs (SPEC §6.5). */
export function ketryxDomain(chainId: number, verifyingContract: Address) {
  return { name: "Ketryx", version: "1", chainId, verifyingContract } as const;
}

export const COMMIT_TYPES = {
  Commit: [
    { name: "jobId", type: "bytes32" },
    { name: "agentId", type: "uint256" },
    { name: "commitment", type: "bytes32" },
    { name: "deadline", type: "uint64" },
  ],
} as const;

export interface CommitMessage {
  jobId: Hex;
  agentId: bigint;
  commitment: Hex;
  deadline: bigint;
}

/** Typed-data payload for signTypedData. */
export function commitTypedData(chainId: number, verifyingContract: Address, message: CommitMessage) {
  return {
    domain: ketryxDomain(chainId, verifyingContract),
    types: COMMIT_TYPES,
    primaryType: "Commit" as const,
    message,
  };
}

/** The digest KetryxJobs recovers the signer from. */
export function commitDigest(chainId: number, verifyingContract: Address, message: CommitMessage): Hex {
  return hashTypedData(commitTypedData(chainId, verifyingContract, message));
}

/**
 * Self registry key for an EVM agent: bytes32(uint256(uint160(agentAddress))).
 * Confirmed against docs.self.xyz "Smart contracts" on 28 Nov 2026.
 */
export function selfAgentKey(agentAddress: Address): Hex {
  return pad(agentAddress.toLowerCase() as Hex, { size: 32 });
}
