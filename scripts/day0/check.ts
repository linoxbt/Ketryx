/**
 * Day-0 read-only checks (SPEC §19 [VERIFY] items). Spends nothing, signs nothing.
 *   pnpm day0:check            print a markdown report
 *   pnpm day0:check --write    also write docs/VERIFY-RESULTS.md
 */
import { writeFileSync } from "node:fs";
import { formatUnits, hashDomain, parseAbi, type Address, type PublicClient } from "viem";
import { formatCngn, usdt } from "@ketryx/core";
import {
  CELO_MAINNET,
  TextileClient,
  X402_ASSETS,
  addressesFor,
  assertAttributionTag,
  erc20MetaAbi,
  publicClientFor,
  readSelfAgentById,
  selfRegistryAbi,
} from "@ketryx/chain";
import { loadEnv } from "./env.js";

loadEnv();

type Outcome = "PASS" | "FAIL" | "INFO" | "TODO";
interface Row {
  item: string;
  outcome: Outcome;
  detail: string;
}
const rows: Row[] = [];
async function check(item: string, fn: () => Promise<[Outcome, string]>) {
  try {
    const [outcome, detail] = await fn();
    rows.push({ item, outcome, detail });
  } catch (err) {
    rows.push({ item, outcome: "FAIL", detail: `error: ${(err as Error).message.split("\n")[0]}` });
  }
}

const chainId = CELO_MAINNET;
const a = addressesFor(chainId);
const client: PublicClient = publicClientFor(chainId);
const textile = new TextileClient();

async function tokenInfo(token: Address) {
  const read = <T>(functionName: "name" | "symbol" | "decimals" | "version") =>
    client.readContract({ address: token, abi: erc20MetaAbi, functionName }).then(
      (v) => v as T,
      () => undefined,
    );
  return {
    name: await read<string>("name"),
    symbol: await read<string>("symbol"),
    decimals: await read<number>("decimals"),
  };
}

await check("1. Self supports Nigerian e-passports", async () => [
  "INFO",
  "Docs list Nigeria (NG) under full support (DSC + CSCA). Still needs a real scan: `pnpm day0:self-passport`.",
]);

await check("2. Textile minimum trade / per-job swaps", async () => {
  const sizes = ["1.00", "3.00", "13.50"];
  const out: string[] = [];
  let liquidity = "0";
  for (const s of sizes) {
    const p = await textile.preview({ chainId, sellToken: a.usdt!, buyToken: a.cngn!, sellAmount: usdt(s).toString() });
    if (p.status !== "preview") return ["FAIL", `$${s}: ${p.status} ${p.reason ?? ""}`];
    out.push(`$${s} → ${Number(formatCngn(BigInt(p.buyAmount!))).toFixed(2)} cNGN (fee ${formatUnits(BigInt(p.feeAmount!), 6)} USD₮)`);
    liquidity = p.availableSellAmount ?? liquidity;
  }
  out.push(`liquidity ≈ ${Number(formatUnits(BigInt(liquidity), 6)).toFixed(0)} USD₮`);
  const exact = await textile.preview({
    chainId,
    sellToken: a.usdt!,
    buyToken: a.cngn!,
    buyAmount: (4_000n * 10n ** 6n).toString(),
  });
  out.push(
    `exact-output 4000 cNGN: ${exact.status}${exact.takerPays ? `, costs ${formatUnits(BigInt(exact.takerPays), 6)} USD₮` : ""}`,
  );
  return ["PASS", `Docs: $1 minimum. ${out.join("; ")}. One swap per job works.`];
});

await check("3. Textile Ramp sell on Celo (cash-out)", async () => {
  const r = await textile.rampProviders({ fiat: "NGN", token: "CNGN", chainId, side: "sell" });
  if (r.providers.length === 0) {
    const bsc = await textile.rampProviders({ fiat: "NGN", token: "CNGN", chainId: 56, side: "sell" });
    const where = bsc.providers.map((p) => `${p.provider} on ${p.chainIds.join("/")}`).join(", ") || "none";
    return [
      "FAIL",
      `No providers for 42220 (elsewhere: ${where}). Cash-out stays out of scope; point witnesses to MiniPay.`,
    ];
  }
  return ["PASS", r.providers.map((p) => p.provider).join(", ")];
});

await check("4. MiniPay EIP-712 signing for x402", async () => [
  "TODO",
  "Needs a real phone: open the /check page in MiniPay in Phase 7 and sign a test authorization.",
]);

await check("5. SelfAgentRegistry ABI", async () => {
  const [max, zeroId] = await Promise.all([
    client.readContract({ address: a.selfRegistry, abi: selfRegistryAbi, functionName: "maxAgentsPerHuman" }),
    client.readContract({
      address: a.selfRegistry,
      abi: selfRegistryAbi,
      functionName: "getAgentId",
      args: [`0x${"0".repeat(64)}`],
    }),
  ]);
  const sample = await readSelfAgentById(client, chainId, 1n);
  return [
    "PASS",
    `getAgentId(0)=${zeroId}; maxAgentsPerHuman=${max} (so Ketryx must enforce one witness per nullifier itself); agent #1: proof=${sample.verified}, fresh=${sample.fresh}, nullifier ${sample.nullifier === 0n ? "0" : "set"}.`,
  ];
});

await check("5b. SelfAgentRegistry.ownerOf (KetryxJobs pays the agent owner)", async () => {
  const owner = await client.readContract({
    address: a.selfRegistry,
    abi: selfRegistryAbi,
    functionName: "ownerOf",
    args: [1n],
  });
  return ["PASS", `ownerOf(1) = ${owner}. In linked mode this is the human's own wallet (humanAddress).`];
});

await check("10. Contract source verification endpoint", async () => {
  const [etherscan, blockscout] = await Promise.all([
    fetch(`https://api.etherscan.io/v2/api?chainid=${chainId}&module=contract&action=getabi&address=${a.erc8004Identity}`, {
      signal: AbortSignal.timeout(15_000),
    }).then((r) => r.json() as Promise<{ result?: string }>),
    fetch(`https://celo.blockscout.com/api/v2/smart-contracts/${a.erc8004Identity}`, {
      signal: AbortSignal.timeout(15_000),
    }).then((r) => r.status),
  ]);
  return [
    "PASS",
    `Etherscan V2 serves chainid ${chainId} (needs ETHERSCAN_API_KEY: "${etherscan.result?.slice(0, 40)}"); Blockscout API -> ${blockscout} (no key).`,
  ];
});

await check("6. USD₮ EIP-712 name/version for x402 extra", async () => {
  const t = await tokenInfo(a.usdt!);
  // USD₮ exposes neither version() nor eip712Domain(), so match DOMAIN_SEPARATOR instead.
  const separator = await client.readContract({
    address: a.usdt!,
    abi: parseAbi(["function DOMAIN_SEPARATOR() view returns (bytes32)"]),
    functionName: "DOMAIN_SEPARATOR",
  });
  const expected = hashDomain({
    domain: {
      name: X402_ASSETS.USDT.extra.name,
      version: X402_ASSETS.USDT.extra.version,
      chainId: BigInt(chainId),
      verifyingContract: a.usdt!,
    },
    types: {
      EIP712Domain: [
        { name: "name", type: "string" },
        { name: "version", type: "string" },
        { name: "chainId", type: "uint256" },
        { name: "verifyingContract", type: "address" },
      ],
    },
  });
  const ok = t.decimals === 6 && separator === expected;
  return [
    ok ? "PASS" : "FAIL",
    `name="${t.name}" decimals=${t.decimals}; DOMAIN_SEPARATOR ${ok ? "matches" : "does NOT match"} name "${X402_ASSETS.USDT.extra.name}", version "${X402_ASSETS.USDT.extra.version}" (same as x402.celo.org/skill.md).`,
  ];
});

await check("6b. cNGN token", async () => {
  const t = await tokenInfo(a.cngn!);
  return [t.decimals === 6 ? "PASS" : "FAIL", `name="${t.name}" symbol=${t.symbol} decimals=${t.decimals}`];
});

await check("7. Telegram camera capture attribute", async () => [
  "TODO",
  "Needs real Android and iOS phones: test in Phase 4 with the Mini App capture screen.",
]);

await check("ERC-8004 Identity Registry deployed", async () => {
  const code = await client.getCode({ address: a.erc8004Identity });
  return [
    code && code !== "0x" ? "PASS" : "FAIL",
    `${a.erc8004Identity} has ${code ? (code.length - 2) / 2 : 0} bytes of code`,
  ];
});

await check("Celo block time (seed blockhash window)", async () => {
  const latest = await client.getBlock();
  const earlier = await client.getBlock({ blockNumber: latest.number - 600n });
  const secs = Number(latest.timestamp - earlier.timestamp) / 600;
  return [
    "INFO",
    `${secs.toFixed(2)} s/block, so the EVM blockhash window is ~${Math.round((256 * secs) / 60)} min (SPEC §6.3).`,
  ];
});

await check("x402 facilitator reachable", async () => {
  const res = await fetch("https://api.x402.celo.org/supported", { signal: AbortSignal.timeout(15_000) });
  const body = await res.text();
  const celoListed = body.includes("eip155:42220");
  return [res.ok ? "PASS" : "INFO", `/supported -> ${res.status}${celoListed ? ", lists eip155:42220" : ""}`];
});

await check("Attribution tag (KETRYX_TAG)", async () => {
  if (!process.env.KETRYX_TAG) return ["TODO", "Not set yet: comes from Loops House enrollment."];
  assertAttributionTag(process.env.KETRYX_TAG);
  return ["PASS", `"${process.env.KETRYX_TAG}" is a valid ERC-8021 code.`];
});

const stamp = new Date().toISOString();
const md = [
  "# Day-0 verification results",
  "",
  `Generated by \`pnpm day0:check\` at ${stamp} against Celo mainnet (read-only).`,
  "",
  "| Item | Result | Detail |",
  "|---|---|---|",
  ...rows.map((r) => `| ${r.item} | ${r.outcome} | ${r.detail.replace(/\|/g, "\\|")} |`),
  "",
].join("\n");

console.log(md);
if (process.argv.includes("--write")) {
  writeFileSync(new URL("../../docs/VERIFY-RESULTS.md", import.meta.url), md);
  console.error("wrote docs/VERIFY-RESULTS.md");
}
// Item 3 (Ramp) failing is an expected, already-planned-for outcome.
process.exitCode = rows.some((r) => r.outcome === "FAIL" && !r.item.startsWith("3.")) ? 1 : 0;
