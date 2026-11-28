import { fromDataSuffix } from "@celo/attribution-tags";
import { describe, expect, it, vi } from "vitest";
import { recoverTypedDataAddress } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  ADDRESSES,
  CELO_MAINNET,
  TextileClient,
  addressesFor,
  assertAttributionTag,
  signTakerControl,
  tagSwapData,
  taggedWalletClient,
} from "../src/index.js";

describe("addresses", () => {
  it("mainnet has every token and registry the spec needs", () => {
    const a = addressesFor(CELO_MAINNET);
    for (const v of Object.values(a)) expect(v).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(a.usdt).toBeDefined();
    expect(a.cngn).toBeDefined();
  });

  it("rejects unknown chains", () => {
    expect(() => addressesFor(1)).toThrow(/Unsupported/);
    expect(Object.keys(ADDRESSES)).toHaveLength(2);
  });
});

describe("attribution", () => {
  it("validates tag format", () => {
    expect(() => assertAttributionTag(undefined)).toThrow(/not set/);
    expect(() => assertAttributionTag("Ketryx-Tag")).toThrow(/must match/);
    expect(() => assertAttributionTag("a".repeat(33))).toThrow(/must match/);
    expect(() => assertAttributionTag("ketryx_01")).not.toThrow();
  });

  it("refuses to build an operator client without a tag", () => {
    expect(() => taggedWalletClient({ chainId: CELO_MAINNET, privateKey: generatePrivateKey(), tag: undefined })).toThrow(
      /must be tagged/,
    );
  });

  it("tags Textile swap calldata so the code decodes back", () => {
    const tagged = tagSwapData("0xdeadbeef", "ketryx_01");
    expect(tagged.startsWith("0xdeadbeef")).toBe(true);
    expect(fromDataSuffix(tagged)?.codes).toEqual(["ketryx_01"]);
  });
});

describe("Textile", () => {
  it("TakerControl proof recovers to the taker", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const proof = await signTakerControl(account, CELO_MAINNET);
    const recovered = await recoverTypedDataAddress({
      domain: { name: "Textile Taker Control", version: "1", chainId: CELO_MAINNET },
      types: {
        TakerControl: [
          { name: "taker", type: "address" },
          { name: "chainId", type: "uint256" },
          { name: "nonce", type: "bytes32" },
          { name: "issuedAt", type: "uint256" },
        ],
      },
      primaryType: "TakerControl",
      message: { taker: account.address, chainId: BigInt(CELO_MAINNET), nonce: proof.nonce, issuedAt: BigInt(proof.issuedAt) },
      signature: proof.signature,
    });
    expect(recovered).toBe(account.address);
    expect(Math.abs(proof.issuedAt - Date.now())).toBeLessThan(5_000); // milliseconds, not seconds
  });

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("unwraps preview data", async () => {
    const fetchImpl = vi.fn(async () => json(200, { data: { status: "preview", buyAmount: "4321673052" } }));
    const t = new TextileClient({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const r = await t.preview({ chainId: CELO_MAINNET, sellToken: "0x1", buyToken: "0x2", sellAmount: "3000000" } as never);
    expect(r.buyAmount).toBe("4321673052");
  });

  it("signs a taker proof only when Textile asks for one", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      bodies.push(body);
      return body.takerProof
        ? json(200, { data: { rfqId: "rfq_1", claimToken: "rfqc_1", status: "quoted" } })
        : json(401, { error: { code: "proof_of_control_required" } });
    });
    const t = new TextileClient({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const q = await t.request(
      { chainId: CELO_MAINNET, sellToken: "0x1", buyToken: "0x2", buyAmount: "1", taker: account.address } as never,
      account,
    );
    expect(q.rfqId).toBe("rfq_1");
    expect(bodies[0]?.takerProof).toBeUndefined();
    expect(bodies[1]?.takerProof).toBeDefined();
  });

  it("sends the claim token on status reads", async () => {
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      expect((init.headers as Record<string, string>)["x-rfq-claim"]).toBe("rfqc_1");
      return json(200, { data: { status: "filled" } });
    });
    const t = new TextileClient({ fetchImpl: fetchImpl as unknown as typeof fetch });
    expect((await t.get("rfq_1", "rfqc_1")).status).toBe("filled");
  });
});

describe("x402 assets", () => {
  it("prices in explicit USD₮ with the signing name, never the symbol or the adapter", async () => {
    const { X402_ASSETS, USDT_FEE_ADAPTER, exactUsdtAccept } = await import("../src/index.js");
    const accept = exactUsdtAccept(5_000_000n, "0x00000000000000000000000000000000000000aa");
    expect(accept.network).toBe("eip155:42220");
    expect(accept.price.asset).toBe(X402_ASSETS.USDT.asset);
    expect(accept.price.asset).not.toBe(USDT_FEE_ADAPTER);
    expect(accept.price.extra).toEqual({ name: "Tether USD", version: "1" });
    expect(() => exactUsdtAccept(0n, "0x00000000000000000000000000000000000000aa")).toThrow();
  });
});
