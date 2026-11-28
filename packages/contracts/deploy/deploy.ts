/**
 * Deploys KetryxJobs with the attribution-tagged wallet client, so the deployment
 * counts as tagged activity like every other Ketryx transaction (SPEC §7.3, §11.7).
 *
 *   pnpm --filter @ketryx/contracts deploy:celo            # mainnet 42220
 *   pnpm --filter @ketryx/contracts deploy:sepolia         # Celo Sepolia 11142220
 *
 * Env (repo-root .env):
 *   DEPLOYER_PK        pays gas for the deployment (any funded key)
 *   ADMIN_ADDRESS      DEFAULT_ADMIN: pause, setSettler, role management (a Safe later)
 *   OPERATOR_ADDRESS   OPERATOR role (address of OPERATOR_PK)
 *   SETTLER_ADDRESS    wallet that runs Textile swaps and approves cNGN to KetryxJobs
 *   KETRYX_TAG         ERC-8021 attribution code
 *   CNGN_ADDRESS       Sepolia only (no cNGN there); pass --mock-cngn to deploy a test token
 *
 * Writes deployments/<chainId>.json (address, tx, constructor args for Celoscan verification).
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { verifyTx } from "@celo/attribution-tags";
import { encodeAbiParameters, getAddress, type Address, type Hex } from "viem";
import { CELO_MAINNET, addressesFor, deployTagged, publicClientFor, taggedWalletClient } from "@ketryx/chain";
import { artifact } from "./artifacts.js";

const rootEnv = resolve(import.meta.dirname, "../../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const need = (k: string): string => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is not set`);
  return v;
};
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const chainId = Number(arg("chain") ?? process.env.CHAIN_ID ?? CELO_MAINNET);
const rpcUrl = arg("rpc");
const addrs = addressesFor(chainId);
const tag = process.env.KETRYX_TAG;

const wallet = taggedWalletClient({ chainId, privateKey: need("DEPLOYER_PK") as Hex, tag, rpcUrl });
const client = publicClientFor(chainId, rpcUrl);

let cngn: Address | undefined = addrs.cngn ?? (process.env.CNGN_ADDRESS as Address | undefined);
if (!cngn && process.argv.includes("--mock-cngn")) {
  const mock = artifact("Mocks.sol", "MockCNGN");
  const hash = await deployTagged(wallet, { abi: mock.abi, bytecode: mock.bytecode });
  cngn = (await client.waitForTransactionReceipt({ hash })).contractAddress!;
  console.log(`MockCNGN (test token) deployed at ${cngn}`);
}
if (!cngn) throw new Error(`No cNGN on chain ${chainId}: set CNGN_ADDRESS or pass --mock-cngn`);

const args = [
  getAddress(need("ADMIN_ADDRESS")),
  getAddress(need("OPERATOR_ADDRESS")),
  getAddress(cngn),
  addrs.selfRegistry,
  getAddress(need("SETTLER_ADDRESS")),
] as const;

const { abi, bytecode } = artifact("KetryxJobs.sol", "KetryxJobs");
console.log(`Deploying KetryxJobs to chain ${chainId} from ${wallet.account.address}`);
const hash = await deployTagged(wallet, { abi, bytecode, args });
const receipt = await client.waitForTransactionReceipt({ hash });
if (receipt.status !== "success" || !receipt.contractAddress) throw new Error(`Deployment failed: ${hash}`);

const tagged = await verifyTx({ client, hash });
const constructorArgs = encodeAbiParameters(
  [{ type: "address" }, { type: "address" }, { type: "address" }, { type: "address" }, { type: "address" }],
  args,
);

const record = {
  chainId,
  address: receipt.contractAddress,
  tx: hash,
  block: Number(receipt.blockNumber),
  deployer: wallet.account.address,
  args: { admin: args[0], operator: args[1], cngn: args[2], selfRegistry: args[3], settler: args[4] },
  constructorArgs,
  attribution: tagged?.codes ?? null,
  deployedAt: new Date().toISOString(),
};
const dir = new URL("../deployments/", import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL(`${chainId}.json`, dir), `${JSON.stringify(record, null, 2)}\n`);

console.log(JSON.stringify(record, null, 2));
console.log(`\nNext:
  1. KETRYX_JOBS_ADDRESS=${receipt.contractAddress} in .env
  2. Verify the source (see packages/contracts/README.md):
     forge verify-contract ${receipt.contractAddress} src/KetryxJobs.sol:KetryxJobs --chain ${chainId} \\
       --constructor-args ${constructorArgs} --verifier etherscan --etherscan-api-key $ETHERSCAN_API_KEY
  3. From SETTLER: approve cNGN to ${receipt.contractAddress}`);
