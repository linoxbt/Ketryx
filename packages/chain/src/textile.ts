import { toDataSuffix } from "@celo/attribution-tags";
import { concat, toHex, type Address, type Hex, type LocalAccount } from "viem";

/**
 * Textile FX RFQ v2 client (SPEC §11.4; fx-docs.textilecredit.com, read 28 Nov 2026).
 * Keyless mode: the taker wallet signs a TakerControl proof on the first firm request;
 * one proof covers that wallet + chain for ~12 h.
 */
export const TEXTILE_API = "https://api.textilecredit.com/v2";

export interface RfqBody {
  chainId: number;
  sellToken: Address;
  buyToken: Address;
  /** Exactly one of sellAmount (exact input) or buyAmount (exact output), base units. */
  sellAmount?: string;
  buyAmount?: string;
}

export interface PreviewResult {
  status: "preview" | "no_quote";
  sellAmount?: string;
  buyAmount?: string;
  feeAmount?: string;
  takerPays?: string;
  rateRay?: string;
  availableSellAmount?: string;
  reason?: string;
}

export interface TxRequest {
  to: Address;
  data: Hex;
  value: string;
  chainId: number;
}

export interface FirmQuote {
  rfqId: string;
  claimToken: string;
  status: "quoted" | "no_quote" | string;
  quote?: {
    sellAmount: string;
    buyAmount: string;
    feeAmount: string;
    takerPays: string;
    expiresAt: string;
    orderDeadline: string;
    reactor: Address;
    taker: Address;
  };
  transactions?: { approval?: TxRequest; swap: TxRequest };
  reason?: string;
}

export interface TakerProof {
  nonce: Hex;
  issuedAt: number;
  signature: Hex;
}

export class TextileError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
  }
}

export async function signTakerControl(account: LocalAccount, chainId: number): Promise<TakerProof> {
  const nonce = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const issuedAt = Date.now(); // milliseconds, per Textile docs
  const signature = await account.signTypedData({
    domain: { name: "Textile Taker Control", version: "1", chainId },
    types: {
      TakerControl: [
        { name: "taker", type: "address" },
        { name: "chainId", type: "uint256" },
        { name: "nonce", type: "bytes32" },
        { name: "issuedAt", type: "uint256" },
      ],
    },
    primaryType: "TakerControl",
    message: { taker: account.address, chainId: BigInt(chainId), nonce, issuedAt: BigInt(issuedAt) },
  });
  return { nonce, issuedAt, signature };
}

/**
 * Appends Ketryx's ERC-8021 tag to Textile's swap calldata. Only for keyless
 * calls (no includeAttribution): with a partner key and includeAttribution,
 * Textile appends its own tag and a second suffix would hide one of them.
 */
export function tagSwapData(swapData: Hex, tag: string): Hex {
  return concat([swapData, toDataSuffix(tag)]);
}

export class TextileClient {
  constructor(
    private readonly opts: { apiBase?: string; apiKey?: string; fetchImpl?: typeof fetch } = {},
  ) {}

  private async call<T>(path: string, init: { method: string; body?: unknown; claim?: string; timeoutMs?: number }): Promise<T> {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (this.opts.apiKey) headers.authorization = `Bearer ${this.opts.apiKey}`;
    if (init.claim) headers["x-rfq-claim"] = init.claim;
    const res = await (this.opts.fetchImpl ?? fetch)(`${this.opts.apiBase ?? TEXTILE_API}${path}`, {
      method: init.method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      // /rfq/request can hold ~70 s on a cold corridor; Textile asks for a 75 s client timeout.
      signal: AbortSignal.timeout(init.timeoutMs ?? 20_000),
    });
    const json = (await res.json().catch(() => null)) as { data?: T; error?: unknown } | null;
    if (!res.ok) throw new TextileError(`Textile ${init.method} ${path} -> ${res.status}`, res.status, json);
    return (json?.data ?? json) as T;
  }

  /** Free, unauthenticated indicative price. no_quote comes back as HTTP 200. */
  preview(body: RfqBody): Promise<PreviewResult> {
    return this.call("/rfq/preview", { method: "POST", body });
  }

  /**
   * Firm quote. Sends unsigned first; signs a TakerControl proof only if Textile
   * asks for one (401), as the docs recommend.
   */
  async request(body: RfqBody & { taker: Address }, taker?: LocalAccount): Promise<FirmQuote> {
    try {
      return await this.call<FirmQuote>("/rfq/request", { method: "POST", body, timeoutMs: 75_000 });
    } catch (err) {
      if (!(err instanceof TextileError) || err.status !== 401 || this.opts.apiKey || !taker) throw err;
      const takerProof = await signTakerControl(taker, body.chainId);
      return this.call<FirmQuote>("/rfq/request", { method: "POST", body: { ...body, takerProof }, timeoutMs: 75_000 });
    }
  }

  submit(rfqId: string, txHash: Hex, claimToken: string) {
    return this.call(`/rfq/${rfqId}/submit`, { method: "POST", body: { txHash }, claim: claimToken });
  }

  get(rfqId: string, claimToken: string) {
    return this.call<{ status: string; [k: string]: unknown }>(`/rfq/${rfqId}`, { method: "GET", claim: claimToken });
  }

  cancel(rfqId: string, claimToken: string) {
    return this.call(`/rfq/${rfqId}/cancel`, { method: "POST", claim: claimToken });
  }

  /** Ramp providers. Celo (42220) returned none on 28 Nov 2026: cash-out is out of scope. */
  rampProviders(q: { fiat: string; token: string; chainId: number; side: "buy" | "sell" }) {
    const qs = new URLSearchParams({ fiat: q.fiat, token: q.token, chainId: String(q.chainId), side: q.side });
    return this.call<{ providers: Array<{ provider: string; chainIds: number[] }> }>(`/ramp/providers?${qs}`, {
      method: "GET",
    });
  }
}
