import { usdt } from "./units.js";

export const JOB_TYPES = ["SHOP_EXISTS", "STOCK_CHECK", "ADDRESS_PRESENCE", "BUILD_STAGE"] as const;
export type JobType = (typeof JOB_TYPES)[number];

export interface ShotSpec {
  role: string;
  label: string;
  /** The handwritten challenge code must be legible in this shot. */
  showsCode: boolean;
}

export interface ChecklistItem {
  key: string;
  label: string;
  kind: "boolean" | "text" | "choice";
  options?: readonly string[];
  required: boolean;
}

export interface JobTypeSpec {
  type: JobType;
  product: "Basic" | "Stock" | "Build stage";
  question: string;
  /** Witnesses drawn at first. */
  witnesses: number;
  /** Witnesses after one escalation. */
  maxWitnesses: number;
  /** What the requester pays, USD₮ base units. */
  priceUsdt: bigint;
  /** What each valid witness earns, USD₮ base units (paid in cNGN). */
  perWitnessUsdt: bigint;
  /** Photo GPS must be within this distance of the target (SPEC §6.6). */
  radiusM: number;
  targetMinutes: readonly [number, number];
  /** Only businesses, never a private person's home (SPEC §14). */
  businessOnly: boolean;
  shots: readonly ShotSpec[];
  checklist: readonly ChecklistItem[];
}

/** SPEC §3.2 and §3.3 (v1.1 pricing). */
export const JOB_CATALOGUE: Record<JobType, JobTypeSpec> = {
  SHOP_EXISTS: {
    type: "SHOP_EXISTS",
    product: "Basic",
    question: "Is there a functioning shop or business at this location, under this name?",
    witnesses: 2,
    maxWitnesses: 3,
    priceUsdt: usdt("5.00"),
    perWitnessUsdt: usdt("1.50"),
    radiusM: 150,
    targetMinutes: [10, 30],
    businessOnly: true,
    shots: [
      { role: "wide", label: "Storefront wide shot with the signage visible", showsCode: false },
      { role: "code", label: "Your handwritten code in front of the entrance", showsCode: true },
    ],
    checklist: [
      { key: "open", label: "Is the shop open right now?", kind: "boolean", required: true },
      { key: "nameSeen", label: "Business name you can see on the sign", kind: "text", required: true },
    ],
  },
  STOCK_CHECK: {
    type: "STOCK_CHECK",
    product: "Stock",
    question: "Does the shop have the named item in stock right now?",
    witnesses: 2,
    maxWitnesses: 3,
    priceUsdt: usdt("6.00"),
    perWitnessUsdt: usdt("1.75"),
    radiusM: 150,
    targetMinutes: [15, 30],
    businessOnly: true,
    shots: [
      { role: "item", label: "The item in hand with your handwritten code", showsCode: true },
      { role: "shelf", label: "The shelf or display it came from", showsCode: false },
    ],
    checklist: [
      { key: "inStock", label: "Is the item in stock?", kind: "boolean", required: true },
      { key: "priceSeen", label: "Price you were told or saw (optional)", kind: "text", required: false },
    ],
  },
  ADDRESS_PRESENCE: {
    type: "ADDRESS_PRESENCE",
    product: "Basic",
    question: "Does the stated business operate at this address?",
    witnesses: 2,
    maxWitnesses: 3,
    priceUsdt: usdt("5.00"),
    perWitnessUsdt: usdt("1.50"),
    radiusM: 150,
    targetMinutes: [15, 40],
    businessOnly: true,
    shots: [
      { role: "exterior", label: "Building exterior with the house number", showsCode: false },
      { role: "sign", label: "Signage or nameplate with your handwritten code", showsCode: true },
    ],
    checklist: [
      { key: "numberMatches", label: "Does the house number match?", kind: "boolean", required: true },
      { key: "nameSeen", label: "Business name on the sign or nameplate", kind: "text", required: true },
      {
        key: "neighbourConfirms",
        label: "Did a neighbour or gateman confirm the business is here?",
        kind: "choice",
        options: ["yes", "no", "not asked"],
        required: true,
      },
    ],
  },
  BUILD_STAGE: {
    type: "BUILD_STAGE",
    product: "Build stage",
    question: "Has construction reached the stated stage?",
    witnesses: 3,
    maxWitnesses: 4,
    priceUsdt: usdt("20.00"),
    perWitnessUsdt: usdt("4.50"),
    radiusM: 300,
    targetMinutes: [30, 90],
    businessOnly: false,
    shots: [
      { role: "side1", label: "Front of the structure", showsCode: false },
      { role: "side2", label: "Second side", showsCode: false },
      { role: "side3", label: "Third side", showsCode: false },
      { role: "side4", label: "Fourth side", showsCode: false },
      { role: "code", label: "Your handwritten code held against the wall", showsCode: true },
    ],
    checklist: [
      {
        key: "stage",
        label: "Highest stage you can see",
        kind: "choice",
        options: ["none", "foundation", "blocks", "lintel", "roof"],
        required: true,
      },
      { key: "workersPresent", label: "Were workers on site?", kind: "boolean", required: false },
    ],
  },
};

export const BUILD_STAGES = ["none", "foundation", "blocks", "lintel", "roof"] as const;

/** Escalation reserve and fees left after the base witnesses are paid. */
export function reserveUsdt(spec: JobTypeSpec): bigint {
  return spec.priceUsdt - spec.perWitnessUsdt * BigInt(spec.witnesses);
}

/** Witness payout total for a given number of valid witnesses, in USD₮ base units. */
export function payoutTotalUsdt(spec: JobTypeSpec, validWitnesses: number): bigint {
  return spec.perWitnessUsdt * BigInt(validWitnesses);
}

/**
 * Onchain deadlines set at openJob. The commit window covers the draw and
 * invitations (10 min per invite, a few re-invites), travel and capture; reveals
 * follow within an hour. Escalation extends both with addWitness.
 */
export const DRAW_AND_TRAVEL_MINUTES = 90;
export const REVEAL_WINDOW_MINUTES = 60;

export function jobDeadlines(spec: JobTypeSpec, from: Date): { commitDeadline: Date; revealDeadline: Date } {
  const commitDeadline = new Date(from.getTime() + (spec.targetMinutes[1] + DRAW_AND_TRAVEL_MINUTES) * 60_000);
  const revealDeadline = new Date(commitDeadline.getTime() + REVEAL_WINDOW_MINUTES * 60_000);
  return { commitDeadline, revealDeadline };
}
