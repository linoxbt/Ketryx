/**
 * Day-0 blocker test (SPEC §19 item 1): one real Nigerian e-passport through
 * Self Agent ID registration on mainnet, in the same `linked` mode witnesses use.
 *
 *   pnpm day0:self-passport --human 0xPAYOUT_WALLET [--network mainnet|testnet]
 *
 * Open the printed link on the phone with the Self app, scan the passport (NFC),
 * and keep this script running. It then:
 *   1. exports the agent key within the 30-minute window and checks it matches,
 *   2. reads the registry: proof, freshness, expiry, nullifier, agents for that human.
 * The exported key is NOT saved or printed: this run only proves the flow works.
 * Run it twice with the same passport to see what a second registration does.
 */
import { requestRegistration } from "@selfxyz/agent-sdk";
import { getAddress, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CELO_MAINNET, CELO_SEPOLIA, publicClientFor, readSelfAgentById, selfRegistryAbi, addressesFor } from "@ketryx/chain";
import { arg, loadEnv } from "./env.js";

loadEnv();

const humanArg = arg("human");
if (!humanArg) {
  console.error("Usage: pnpm day0:self-passport --human 0xPAYOUT_WALLET [--network mainnet|testnet]");
  process.exit(2);
}
const humanAddress: Address = getAddress(humanArg);
const network = (arg("network") ?? "mainnet") as "mainnet" | "testnet";
const chainId = network === "mainnet" ? CELO_MAINNET : CELO_SEPOLIA;

const session = await requestRegistration({
  mode: "linked",
  network,
  humanAddress,
  disclosures: { minimumAge: 18 },
});

console.log(`\nRegistration session (${network}), expires ${session.expiresAt}`);
console.log(`Agent address: ${session.agentAddress}`);
console.log(`\nOpen on the phone:  ${session.deepLink}`);
console.log(`Or scan this QR:    ${session.scanUrl}\n`);
for (const line of session.humanInstructions) console.log(`  • ${line}`);
console.log("\nWaiting for the passport scan (up to 30 minutes)…");

const started = Date.now();
const result = await session.waitForCompletion({ timeoutMs: 30 * 60_000, pollIntervalMs: 5_000 });
console.log(`\nRegistered agentId ${result.agentId} in ${Math.round((Date.now() - started) / 1000)} s`);

const key = (await session.exportKey()) as `0x${string}`;
const exportedAddress = privateKeyToAccount(key).address;
const keyMatches = exportedAddress.toLowerCase() === result.agentAddress.toLowerCase();
console.log(`Key export: ${keyMatches ? "OK, matches the agent address" : `MISMATCH (${exportedAddress})`}`);

const client = publicClientFor(chainId);
const status = await readSelfAgentById(client, chainId, BigInt(result.agentId));
const agentsForHuman = await client.readContract({
  address: addressesFor(chainId).selfRegistry,
  abi: selfRegistryAbi,
  functionName: "getAgentCountForHuman",
  args: [status.nullifier],
});

const ok = keyMatches && status.verified && status.fresh;
console.log(
  JSON.stringify(
    {
      result: ok ? "PASS" : "FAIL",
      network,
      agentId: result.agentId,
      agentAddress: result.agentAddress,
      hasHumanProof: status.verified,
      isProofFresh: status.fresh,
      proofExpiresAt: new Date(Number(status.expiresAt) * 1000).toISOString(),
      nullifier: status.nullifier.toString(),
      agentsForThisHuman: agentsForHuman.toString(),
      note:
        agentsForHuman > 1n
          ? "This passport already has other agents. Ketryx accepts only one witness per nullifier."
          : "First agent for this passport.",
    },
    null,
    2,
  ),
);
process.exitCode = ok ? 0 : 1;
