import { describe, expect, it } from "vitest";
import { concat, keccak256, numberToHex, pad, recoverTypedDataAddress, stringToBytes } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  commitDigest,
  commitTypedData,
  evidenceCommitment,
  hashCanonical,
  randomBytes32,
  seedCommit,
  selfAgentKey,
} from "../src/index.js";

describe("hashing", () => {
  it("hashes the canonical encoding", () => {
    expect(hashCanonical({ b: 2, a: 1 })).toBe(keccak256(stringToBytes('{"a":1,"b":2}')));
  });

  it("commitment equals keccak256(abi.encode(bytes32, bytes32, uint256))", () => {
    const m = randomBytes32();
    const salt = randomBytes32();
    const agentId = 42n;
    // abi.encode of three static words is just their 32-byte concatenation.
    const manual = keccak256(concat([m, salt, pad(numberToHex(agentId), { size: 32 })]));
    expect(evidenceCommitment(m, salt, agentId)).toBe(manual);
  });

  it("seed commit is keccak256 of the raw seed", () => {
    const s = randomBytes32();
    expect(seedCommit(s)).toBe(keccak256(s));
    expect(() => seedCommit("0x1234")).toThrow(/32 bytes/);
  });

  it("random bytes are 32 bytes and differ", () => {
    const a = randomBytes32();
    expect(a).toMatch(/^0x[0-9a-f]{64}$/);
    expect(randomBytes32()).not.toBe(a);
  });
});

describe("EIP-712 commit", () => {
  const contract = "0x00000000000000000000000000000000000000aa" as const;

  it("a witness signature recovers to the witness agent address", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const message = { jobId: randomBytes32(), agentId: 7n, commitment: randomBytes32(), deadline: 1_800_000_000n };
    const typed = commitTypedData(42220, contract, message);
    const signature = await account.signTypedData(typed);
    expect(await recoverTypedDataAddress({ ...typed, signature })).toBe(account.address);
    expect(commitDigest(42220, contract, message)).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it("the digest is bound to the chain", () => {
    const message = { jobId: randomBytes32(), agentId: 7n, commitment: randomBytes32(), deadline: 1n };
    expect(commitDigest(42220, contract, message)).not.toBe(commitDigest(11142220, contract, message));
  });

  it("self agent key is the address left-padded to 32 bytes", () => {
    expect(selfAgentKey("0xAbCdEf0000000000000000000000000000001234")).toBe(
      "0x000000000000000000000000abcdef0000000000000000000000000000001234",
    );
  });
});
