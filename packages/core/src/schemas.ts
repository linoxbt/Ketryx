import { z } from "zod";
import { JOB_TYPES } from "./jobs.js";

const hex32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "expected 32-byte hex");
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "expected an address");

export const LatLngSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const JobTypeSchema = z.enum(JOB_TYPES);

/** GET /v1/quote */
export const QuoteQuerySchema = z.object({
  type: JobTypeSchema,
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

/** POST /v1/jobs body (SPEC §8.1). */
export const CreateJobSchema = z.object({
  type: JobTypeSchema,
  target: LatLngSchema.extend({
    address: z.string().max(300).optional(),
    name: z.string().min(1).max(120),
    description: z.string().max(1000).optional(),
    /** STOCK_CHECK: the item to find; BUILD_STAGE: the claimed stage. */
    claim: z.string().max(200).optional(),
  }),
  referencePhotoUrl: z.url().optional(),
  webhookUrl: z.url().optional(),
});
export type CreateJobInput = z.infer<typeof CreateJobSchema>;

export const PhotoEntrySchema = z.object({
  role: z.string(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().positive(),
  capturedAt: z.iso.datetime(),
  lat: z.number(),
  lng: z.number(),
  accuracyM: z.number().nonnegative(),
});

/** Evidence manifest; its canonical JSON is hashed into the commitment (SPEC §6.5). */
export const ManifestSchema = z.object({
  jobId: hex32,
  agentId: z.string().regex(/^\d+$/, "agentId as a decimal string"),
  code: z.string(),
  checklist: z.record(z.string(), z.union([z.string(), z.boolean(), z.number()])),
  photos: z.array(PhotoEntrySchema).min(1),
  device: z.object({ platform: z.string(), tgVersion: z.string().optional() }),
  submittedAt: z.iso.datetime(),
});
export type Manifest = z.infer<typeof ManifestSchema>;

export const VERDICTS = ["CONFIRMED", "NOT_CONFIRMED", "DISPUTED", "INCONCLUSIVE"] as const;
export type VerdictLabel = (typeof VERDICTS)[number];

/** Vision model output, forced through tool use (SPEC §6.6). */
export const VisionVerdictSchema = z.object({
  witnesses: z.array(
    z.object({
      agentId: z.string(),
      codeLegible: z.boolean(),
      codeMatches: z.boolean(),
      sceneMatchesTarget: z.number().min(0).max(1),
      checklist: z.record(z.string(), z.unknown()),
      concerns: z.array(z.string()),
    }),
  ),
  crossWitness: z.object({
    sameLocationConfidence: z.number().min(0).max(1),
    agreementScore: z.number().min(0).max(1),
    disagreements: z.array(z.string()),
  }),
  verdict: z.enum(VERDICTS),
  rationale: z.string().max(900),
});
export type VisionVerdict = z.infer<typeof VisionVerdictSchema>;

export const WitnessProfileSchema = z.object({
  payoutAddress: address,
  zones: z.array(z.string().regex(/^[0-9bcdefghjkmnpqrstuvwxyz]{6}$/)).min(1).max(40),
  availability: z.object({
    /** 0 = Sunday … 6 = Saturday, local Lagos time. */
    days: z.array(z.number().int().min(0).max(6)).min(1),
    fromHour: z.number().int().min(7).max(19),
    toHour: z.number().int().min(7).max(19),
  }),
});
