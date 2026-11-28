import { describe, expect, it } from "vitest";
import {
  CreateJobSchema,
  JOB_CATALOGUE,
  JOB_TYPES,
  canOrder,
  canTransition,
  cellsWithinRadius,
  distanceToCellMeters,
  geohashBbox,
  geohashEncode,
  haversineMeters,
  reserveUsdt,
  resolveTier,
  usdt,
} from "../src/index.js";

describe("job catalogue and pricing", () => {
  it("matches SPEC v1.1 §3.3", () => {
    expect(JOB_CATALOGUE.SHOP_EXISTS.priceUsdt).toBe(usdt("5"));
    expect(JOB_CATALOGUE.STOCK_CHECK.priceUsdt).toBe(usdt("6"));
    expect(JOB_CATALOGUE.BUILD_STAGE.priceUsdt).toBe(usdt("20"));
    expect(reserveUsdt(JOB_CATALOGUE.BUILD_STAGE)).toBe(usdt("6.50"));
  });

  it.each(JOB_TYPES)("%s: the reserve can pay the escalation witness", (t) => {
    const spec = JOB_CATALOGUE[t];
    expect(spec.maxWitnesses).toBe(spec.witnesses + 1);
    expect(reserveUsdt(spec)).toBeGreaterThanOrEqual(spec.perWitnessUsdt);
  });

  it.each(JOB_TYPES)("%s: exactly the code shot shows the code", (t) => {
    expect(JOB_CATALOGUE[t].shots.filter((s) => s.showsCode)).toHaveLength(1);
  });

  it("every per-job payout is above Textile's $1 minimum", () => {
    for (const t of JOB_TYPES) {
      const s = JOB_CATALOGUE[t];
      expect(s.perWitnessUsdt * BigInt(s.witnesses)).toBeGreaterThanOrEqual(usdt("1"));
    }
  });
});

describe("requester tiers", () => {
  it("Self decides who is served and limited", () => {
    expect(resolveTier({ kind: "agent", selfVerified: true })).toBe("self_verified_agent");
    expect(resolveTier({ kind: "agent", selfVerified: false })).toBe("unverified_agent");
    expect(resolveTier({ kind: "human", selfVerified: false })).toBe("human");
  });

  it("unverified agents get Basic only, 2 per day", () => {
    expect(canOrder("unverified_agent", "BUILD_STAGE", 0)).toEqual({ ok: false, reason: "job_type_not_allowed" });
    expect(canOrder("unverified_agent", "SHOP_EXISTS", 1)).toEqual({ ok: true });
    expect(canOrder("unverified_agent", "SHOP_EXISTS", 2)).toEqual({ ok: false, reason: "daily_limit_reached" });
    expect(canOrder("self_verified_agent", "BUILD_STAGE", 19)).toEqual({ ok: true });
  });
});

describe("job state machine", () => {
  it("follows SPEC §6.1", () => {
    expect(canTransition("FUNDED", "DRAWING")).toBe(true);
    expect(canTransition("SCORING", "ESCALATED")).toBe(true);
    expect(canTransition("ESCALATED", "DRAWING")).toBe(true);
    expect(canTransition("FUNDED", "SETTLED")).toBe(false);
    expect(canTransition("COLLECTING", "CANCELLED")).toBe(true);
    expect(canTransition("SETTLED", "CANCELLED")).toBe(false);
  });
});

describe("geo", () => {
  it("encodes the reference geohash vector", () => {
    expect(geohashEncode({ lat: 57.64911, lng: 10.40744 }, 11)).toBe("u4pruydqqvj");
  });

  it("bbox contains the encoded point", () => {
    const p = { lat: 6.5244, lng: 3.3792 }; // Lagos
    const b = geohashBbox(geohashEncode(p, 6));
    expect(p.lat).toBeGreaterThanOrEqual(b.latLo);
    expect(p.lat).toBeLessThanOrEqual(b.latHi);
    expect(p.lng).toBeGreaterThanOrEqual(b.lngLo);
    expect(p.lng).toBeLessThanOrEqual(b.lngHi);
  });

  it("haversine: one degree of latitude is about 111.2 km", () => {
    expect(haversineMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111_195, -2);
  });

  it("cells within 3 km cover every point within 3 km", () => {
    const center = { lat: 8.4939, lng: 8.5157 }; // Lafia
    const cells = new Set(cellsWithinRadius(center, 3000));
    for (const c of cells) expect(distanceToCellMeters(center, c)).toBeLessThanOrEqual(3000);
    for (let i = 0; i < 300; i++) {
      const r = 2990 * Math.sqrt(Math.random());
      const t = 2 * Math.PI * Math.random();
      const p = {
        lat: center.lat + (r * Math.cos(t)) / 111_320,
        lng: center.lng + (r * Math.sin(t)) / (111_320 * Math.cos((center.lat * Math.PI) / 180)),
      };
      if (haversineMeters(center, p) <= 3000) expect(cells.has(geohashEncode(p, 6))).toBe(true);
    }
  });
});

describe("schemas", () => {
  it("accepts a valid job and rejects a bad one", () => {
    const ok = CreateJobSchema.safeParse({ type: "SHOP_EXISTS", target: { lat: 6.5, lng: 3.4, name: "Ade Stores" } });
    expect(ok.success).toBe(true);
    const bad = CreateJobSchema.safeParse({ type: "KYC", target: { lat: 200, lng: 3.4, name: "" } });
    expect(bad.success).toBe(false);
  });
});
