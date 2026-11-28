import { describe, expect, it } from "vitest";
import {
  CROCKFORD,
  allDistinctHumans,
  challengeCode,
  codesMatch,
  deriveSeed,
  drawOrder,
  normalizeCode,
  poolHash,
  randomBytes32,
} from "../src/index.js";

const pool = [
  { agentId: 1n, nullifier: 100n },
  { agentId: 2n, nullifier: 200n },
  { agentId: 3n, nullifier: 300n },
  { agentId: 4n, nullifier: 100n }, // same human as agent 1
  { agentId: 5n, nullifier: 500n },
  { agentId: 6n, nullifier: 600n },
];

describe("draw", () => {
  const seed = deriveSeed(randomBytes32(), randomBytes32(), randomBytes32());

  it("is deterministic for a seed and independent of pool order", () => {
    const a = drawOrder(seed, pool).map((m) => m.agentId);
    const b = drawOrder(seed, [...pool].reverse()).map((m) => m.agentId);
    expect(a).toEqual(b);
  });

  it("keeps one agent per human", () => {
    const order = drawOrder(seed, pool);
    expect(order).toHaveLength(5);
    expect(allDistinctHumans(order)).toBe(true);
  });

  it("removes excluded humans (requester, blocklist)", () => {
    const order = drawOrder(seed, pool, [200n, 500n]);
    expect(order.map((m) => m.nullifier)).not.toContain(200n);
    expect(order.map((m) => m.nullifier)).not.toContain(500n);
  });

  it("changes with the seed", () => {
    const orders = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const s = deriveSeed(randomBytes32(), randomBytes32(), randomBytes32());
      orders.add(drawOrder(s, pool).map((m) => m.agentId).join(","));
    }
    expect(orders.size).toBeGreaterThan(5);
  });

  it("pool hash ignores order and duplicates", () => {
    expect(poolHash([3n, 1n, 2n])).toBe(poolHash([1n, 2n, 3n, 3n]));
    expect(poolHash([1n, 2n])).not.toBe(poolHash([1n, 2n, 3n]));
  });

  it("rejects malformed inputs", () => {
    expect(() => deriveSeed("0x01", randomBytes32(), randomBytes32())).toThrow();
  });
});

describe("challenge codes", () => {
  const seed = randomBytes32();
  const shape = new RegExp(`^K[${CROCKFORD}]-[${CROCKFORD}]{4}$`);

  it("look like K7-4QX2 and avoid ambiguous letters", () => {
    for (let id = 1n; id <= 200n; id++) {
      const code = challengeCode(seed, id);
      expect(code).toMatch(shape);
      expect(code.slice(1)).not.toMatch(/[ILOU]/);
    }
  });

  it("are personal: witnesses on one job get different codes", () => {
    const codes = new Set(Array.from({ length: 50 }, (_, i) => challengeCode(seed, BigInt(i + 1))));
    expect(codes.size).toBe(50);
  });

  it("are deterministic", () => {
    expect(challengeCode(seed, 9n)).toBe(challengeCode(seed, 9n));
  });

  it("match handwriting read with look-alikes and spacing", () => {
    expect(normalizeCode("k7 - 4qx2")).toBe("K74QX2");
    expect(codesMatch("K0-1AB2", "KO-lAB2")).toBe(true);
    expect(codesMatch("K7-4QX2", "K7-4QX3")).toBe(false);
  });
});
