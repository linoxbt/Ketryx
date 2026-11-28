import { describe, expect, it } from "vitest";
import { canonicalJSON } from "../src/index.js";

describe("canonicalJSON", () => {
  it("sorts keys at every depth and drops whitespace", () => {
    expect(canonicalJSON({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: "x" } })).toBe(
      '{"a":{"c":"x","d":[3,{"y":2,"z":1}]},"b":1}',
    );
  });

  it("is independent of insertion order", () => {
    const a = { jobId: "0x1", photos: [{ role: "wide", sha256: "ab" }], code: "K7-4QX2" };
    const b = { code: "K7-4QX2", photos: [{ sha256: "ab", role: "wide" }], jobId: "0x1" };
    expect(canonicalJSON(a)).toBe(canonicalJSON(b));
  });

  it("drops undefined object members", () => {
    expect(canonicalJSON({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it("escapes strings like JSON", () => {
    expect(canonicalJSON({ s: 'Ade "Stores"\n' })).toBe('{"s":"Ade \\"Stores\\"\\n"}');
  });

  it("rejects values that have no single encoding", () => {
    expect(() => canonicalJSON({ n: Number.NaN })).toThrow(/non-finite/);
    expect(() => canonicalJSON({ n: 1n })).toThrow(/bigint/);
    expect(() => canonicalJSON([undefined])).toThrow(/unsupported/);
    expect(() => canonicalJSON({ d: new Date(0) })).toThrow(/non-plain/);
  });
});
