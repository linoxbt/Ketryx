import { paymentMiddleware } from "@x402/hono";
import { x402ResourceServer, type FacilitatorClient, type HTTPTransportContext } from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { CreateJobSchema, JOB_CATALOGUE } from "@ketryx/core";
import { X402_ASSETS, X402_NETWORK } from "@ketryx/chain";

/** Response header the job handler sets so the settle hook knows which job was paid. */
export const JOB_ID_HEADER = "x-ketryx-job-id";

export interface Settled {
  jobId: string;
  transaction: string;
  payer?: string;
  amount?: string;
  network: string;
}

/**
 * x402 seller for POST /v1/jobs (SPEC §8.2).
 * - Price per job type, always in explicit USD₮ with its EIP-712 name/version:
 *   a bare "$5" would silently resolve to USDC on Celo.
 * - Order: verify → handler (creates the job, CREATED) → settle → afterSettle hook.
 *   Only the hook marks a job paid, with the real settlement transaction, so a
 *   failed settlement never produces a funded job.
 */
export function jobPaymentMiddleware(deps: {
  facilitator: FacilitatorClient;
  payTo: string;
  /** Public URL of the paid resource (the request URL is internal behind a proxy). */
  resourceUrl: string;
  onSettled: (s: Settled) => Promise<void>;
}) {
  const server = new x402ResourceServer(deps.facilitator);
  server.register(X402_NETWORK, new ExactEvmScheme());

  server.onAfterSettle(async (ctx) => {
    if (!ctx.result.success) return;
    const headers = (ctx.transportContext as HTTPTransportContext | undefined)?.responseHeaders as
      | Record<string, string>
      | undefined;
    const jobId = headers?.[JOB_ID_HEADER];
    if (!jobId) return;
    try {
      await deps.onSettled({
        jobId,
        transaction: ctx.result.transaction,
        payer: ctx.result.payer,
        amount: ctx.result.amount,
        network: ctx.result.network,
      });
    } catch (err) {
      // Funds have moved: never fail the response here. The job stays CREATED with no
      // payment_tx and shows up in reconciliation (payment logged by the facilitator).
      console.error(`[x402] settled job ${jobId} (tx ${ctx.result.transaction}) but recording failed`, err);
    }
  });

  return paymentMiddleware(
    {
      "POST /v1/jobs": {
        accepts: {
          scheme: "exact",
          network: X402_NETWORK,
          payTo: deps.payTo,
          maxTimeoutSeconds: 300,
          price: async (ctx) => {
            const body = CreateJobSchema.safeParse(await ctx.adapter.getBody?.());
            // The order guard has already rejected invalid bodies; fall back to the cheapest product.
            const spec = JOB_CATALOGUE[body.success ? body.data.type : "SHOP_EXISTS"];
            return { amount: spec.priceUsdt.toString(), asset: X402_ASSETS.USDT.asset, extra: { ...X402_ASSETS.USDT.extra } };
          },
        },
        resource: deps.resourceUrl,
        description:
          "Ketryx physical-world verification: 2–3 distinct Self-verified human witnesses check a real place in Nigeria.",
        mimeType: "application/json",
        serviceName: "Ketryx",
      },
    },
    server,
  );
}
