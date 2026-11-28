/**
 * Registers Ketryx in the ERC-8004 Identity Registry (SPEC §11.6).
 *
 *   pnpm day0:erc8004-register [--uri https://api.ketryx.xyz/.well-known/agent-card.json] [--chain 42220]
 *
 * Env: ERC8004_OWNER_PK (the key that will OWN the identity), KETRYX_TAG.
 *
 * Read before running:
 * - register() mints the identity NFT to the sender AND publishes the sender as
 *   the agent's payment wallet. Use the key that should own Ketryx's identity.
 *   Change the payee later with setAgentWallet (needs a signature from the new wallet).
 * - Host agent-card.json at the URI first. After registering, add the returned
 *   agentId to its "registrations" entry and redeploy the file (same URI, so no
 *   setAgentURI call is needed).
 * - The transaction is attribution-tagged, like every Ketryx transaction.
 */
import { parseEventLogs } from "viem";
import { addressesFor, erc8004IdentityAbi, publicClientFor, taggedWalletClient } from "@ketryx/chain";
import { arg, chainIdFromArgs, loadEnv, requireEnv } from "./env.js";

loadEnv();

const chainId = chainIdFromArgs();
const uri = arg("uri") ?? "https://api.ketryx.xyz/.well-known/agent-card.json";
const registry = addressesFor(chainId).erc8004Identity;

const card = await fetch(uri, { signal: AbortSignal.timeout(15_000) }).then(
  (r) => (r.ok ? r.json() : null),
  () => null,
);
if (!card || (card as { name?: string }).name !== "Ketryx") {
  console.error(`agent card not reachable or not Ketryx's at ${uri}. Host agent-card.json first.`);
  process.exit(1);
}

const wallet = taggedWalletClient({
  chainId,
  privateKey: requireEnv("ERC8004_OWNER_PK") as `0x${string}`,
  tag: process.env.KETRYX_TAG,
});
const client = publicClientFor(chainId);

console.log(`Registering ${uri}\n  registry ${registry} on chain ${chainId}\n  owner + agent wallet ${wallet.account.address}`);
const { request } = await client.simulateContract({
  account: wallet.account,
  address: registry,
  abi: erc8004IdentityAbi,
  functionName: "register",
  args: [uri],
});
const hash = await wallet.writeContract(request);
const receipt = await client.waitForTransactionReceipt({ hash });
const [registered] = parseEventLogs({ abi: erc8004IdentityAbi, eventName: "Registered", logs: receipt.logs });
if (!registered) throw new Error(`No Registered event in ${hash}`);

const agentId = registered.args.agentId;
console.log(`\nRegistered: agentId ${agentId}\n  tx ${hash}`);
console.log(`\nNext:\n  1. Set KETRYX_AGENT_ID=${agentId} in .env`);
console.log(`  2. Add { "agentId": ${agentId}, "agentRegistry": "eip155:${chainId}:${registry}" } to agent-card.json "registrations" and redeploy it`);
console.log(`  3. pnpm verify-tags ${hash}`);
console.log(`  4. Check it on https://8004scan.io`);
