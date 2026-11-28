import { encodeAbiParameters, encodePacked, keccak256, concat, type Hex } from "viem";
import { assertBytes32 } from "./hashing.js";

/**
 * Random witness draw (SPEC §6.3).
 *
 *   seed     = keccak256(serverSeed ‖ blockhash(openJobBlock + 2) ‖ jobId)
 *   rank(a)  = keccak256(seed ‖ uint256 agentId)       — ascending order wins
 *   poolHash = keccak256(abi.encode(uint256[] sortedAgentIds))
 *
 * serverSeed is committed onchain before the block hash exists, so the operator
 * can't pick the seed after seeing the block, and the target can't pick witnesses.
 */
export function deriveSeed(serverSeed: Hex, blockHash: Hex, jobId: Hex): Hex {
  assertBytes32(serverSeed, "serverSeed");
  assertBytes32(blockHash, "blockHash");
  assertBytes32(jobId, "jobId");
  return keccak256(concat([serverSeed, blockHash, jobId]));
}

export function drawRank(seed: Hex, agentId: bigint): bigint {
  return BigInt(keccak256(encodePacked(["bytes32", "uint256"], [seed, agentId])));
}

export function poolHash(agentIds: readonly bigint[]): Hex {
  const sorted = [...new Set(agentIds)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return keccak256(encodeAbiParameters([{ type: "uint256[]" }], [sorted]));
}

export interface PoolMember {
  agentId: bigint;
  /** Self human nullifier. Two members with the same nullifier are the same person. */
  nullifier: bigint;
}

/**
 * Orders the eligible pool for invitations. Only the best-ranked agent of each
 * human is kept, and any excluded nullifiers (requester, blocklist, flagged)
 * are removed. Invitations go down this list; a decline or timeout moves to the next.
 */
export function drawOrder<T extends PoolMember>(
  seed: Hex,
  pool: readonly T[],
  excludeNullifiers: Iterable<bigint> = [],
): T[] {
  const excluded = new Set(excludeNullifiers);
  const ranked = pool
    .filter((m) => !excluded.has(m.nullifier))
    .map((m) => ({ m, r: drawRank(seed, m.agentId) }))
    .sort((a, b) => (a.r < b.r ? -1 : a.r > b.r ? 1 : 0));
  const seen = new Set<bigint>();
  const out: T[] = [];
  for (const { m } of ranked) {
    if (seen.has(m.nullifier)) continue;
    seen.add(m.nullifier);
    out.push(m);
  }
  return out;
}

/** True when every nullifier is distinct (the rule KetryxJobs.assign enforces onchain). */
export function allDistinctHumans(members: readonly PoolMember[]): boolean {
  return new Set(members.map((m) => m.nullifier)).size === members.length;
}
