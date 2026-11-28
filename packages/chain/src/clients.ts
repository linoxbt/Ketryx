import { withAttribution } from "@celo/attribution-tags";
import {
  createPublicClient,
  createWalletClient,
  encodeDeployData,
  http,
  type Abi,
  type Account,
  type Chain,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo, celoSepolia } from "viem/chains";
import { CELO_MAINNET, CELO_SEPOLIA } from "./addresses.js";

export const DEFAULT_RPC: Record<number, string> = {
  [CELO_MAINNET]: "https://forno.celo.org",
  [CELO_SEPOLIA]: "https://forno.celo-sepolia.celo-testnet.org",
};

export function chainFor(chainId: number): Chain {
  if (chainId === CELO_MAINNET) return celo;
  if (chainId === CELO_SEPOLIA) return celoSepolia;
  throw new Error(`Unsupported chain ${chainId}`);
}

export function publicClientFor(chainId: number, rpcUrl = DEFAULT_RPC[chainId]): PublicClient {
  return createPublicClient({ chain: chainFor(chainId), transport: http(rpcUrl) }) as PublicClient;
}

/** ERC-8021 attribution code rules (SPEC §11.7). */
export function assertAttributionTag(tag: string | undefined): asserts tag is string {
  if (!tag) throw new Error("KETRYX_TAG is not set: every operator transaction must be tagged (SPEC §11.7)");
  if (!/^[a-z0-9_]{1,32}$/.test(tag)) throw new Error(`KETRYX_TAG "${tag}" must match [a-z0-9_]{1,32}`);
}

/**
 * Deploys a contract through the tagged client. withAttribution wraps sendTransaction
 * and writeContract but NOT deployContract (checked 28 Nov 2026: deployments sent with
 * deployContract carried no tag), so encode the init code and send it ourselves.
 * The tag lands after the ABI-encoded constructor arguments; Solidity's constructor
 * decoding ignores trailing bytes for static argument types (covered by the E2E run).
 */
export async function deployTagged(
  wallet: ReturnType<typeof taggedWalletClient>,
  params: { abi: Abi; bytecode: Hex; args?: readonly unknown[] },
): Promise<Hex> {
  const data = encodeDeployData({ abi: params.abi, bytecode: params.bytecode, args: params.args ?? [] } as never);
  return wallet.sendTransaction({ data } as never);
}

/**
 * The only way Ketryx code should get a signing client for OPERATOR or SETTLER:
 * every sendTransaction / writeContract carries the attribution tag.
 * Don't use sendCalls (EIP-5792) with it — withAttribution doesn't wrap batches.
 */
export function taggedWalletClient(opts: {
  chainId: number;
  privateKey: `0x${string}`;
  tag: string | undefined;
  rpcUrl?: string;
}) {
  assertAttributionTag(opts.tag);
  const account: Account = privateKeyToAccount(opts.privateKey);
  return createWalletClient({
    account,
    chain: chainFor(opts.chainId),
    transport: http(opts.rpcUrl ?? DEFAULT_RPC[opts.chainId]),
  }).extend(withAttribution(opts.tag));
}
