import type { Address, PublicClient } from "viem";
import { selfAgentKey } from "@ketryx/core";
import { selfRegistryAbi } from "./abis.js";
import { addressesFor } from "./addresses.js";

export interface SelfAgentStatus {
  agentId: bigint;
  /** hasHumanProof — stays true after expiry. */
  verified: boolean;
  /** isProofFresh — the check that actually matters. */
  fresh: boolean;
  expiresAt: bigint;
  nullifier: bigint;
}

/** Reads an agent's Self status by its EVM address. agentId 0 means not registered. */
export async function readSelfAgent(client: PublicClient, chainId: number, agentAddress: Address): Promise<SelfAgentStatus> {
  const registry = addressesFor(chainId).selfRegistry;
  const agentId = await client.readContract({
    address: registry,
    abi: selfRegistryAbi,
    functionName: "getAgentId",
    args: [selfAgentKey(agentAddress)],
  });
  if (agentId === 0n) return { agentId, verified: false, fresh: false, expiresAt: 0n, nullifier: 0n };
  return readSelfAgentById(client, chainId, agentId);
}

export async function readSelfAgentById(client: PublicClient, chainId: number, agentId: bigint): Promise<SelfAgentStatus> {
  const registry = addressesFor(chainId).selfRegistry;
  const call = <F extends "hasHumanProof" | "isProofFresh" | "proofExpiresAt" | "getHumanNullifier">(functionName: F) =>
    client.readContract({ address: registry, abi: selfRegistryAbi, functionName, args: [agentId] } as never);
  const [verified, fresh, expiresAt, nullifier] = (await Promise.all([
    call("hasHumanProof"),
    call("isProofFresh"),
    call("proofExpiresAt"),
    call("getHumanNullifier"),
  ])) as [boolean, boolean, bigint, bigint];
  return { agentId, verified, fresh, expiresAt, nullifier };
}

/** Eligible as a Ketryx witness right now (SPEC §6.2, first rule). */
export const isEligibleSelfAgent = (s: SelfAgentStatus): boolean => s.agentId !== 0n && s.verified && s.fresh;
