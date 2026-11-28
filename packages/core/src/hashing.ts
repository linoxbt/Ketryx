import { encodeAbiParameters, keccak256, stringToBytes, toHex, type Hex } from "viem";
import { canonicalJSON } from "./canonical.js";

/** keccak256 of the canonical JSON encoding. Used for manifests, job specs and reports. */
export function hashCanonical(value: unknown): Hex {
  return keccak256(stringToBytes(canonicalJSON(value)));
}

export const manifestHash = hashCanonical;
export const specHash = hashCanonical;
export const reportHash = hashCanonical;

/**
 * commitment = keccak256(abi.encode(manifestHash, salt, agentId)), matching
 * KetryxJobs.revealEvidence (SPEC §6.5, §7.1).
 */
export function evidenceCommitment(manifestHashValue: Hex, salt: Hex, agentId: bigint): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }],
      [manifestHashValue, salt, agentId],
    ),
  );
}

/** seedCommit = keccak256(serverSeed), stored onchain at openJob (SPEC §6.3). */
export function seedCommit(serverSeed: Hex): Hex {
  assertBytes32(serverSeed, "serverSeed");
  return keccak256(serverSeed);
}

/** 32 cryptographically random bytes as 0x-hex. Used for server seeds, salts and job ids. */
export function randomBytes32(): Hex {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

export function assertBytes32(value: Hex, name = "value"): void {
  if (!/^0x[0-9a-fA-F]{64}$/.test(value)) throw new TypeError(`${name} must be 32 bytes of hex`);
}
