import type { Address, Hex } from "viem";
import { ketryxJobsAbi, publicClientFor, taggedWalletClient } from "@ketryx/chain";

export interface OnchainJob {
  status: number; // KetryxJobs.Status; 0 = None
  commitDeadline: bigint;
  revealDeadline: bigint;
}

export interface OpenJobArgs {
  jobId: Hex;
  specHash: Hex;
  requester: Address;
  feeUsdt: bigint;
  paymentTx: Hex;
  maxWitnesses: number;
  commitDeadline: bigint;
  revealDeadline: bigint;
  seedCommit: Hex;
}

/** The slice of KetryxJobs the workers write to. Tests substitute a fake. */
export interface KetryxJobsClient {
  readJob(jobId: Hex): Promise<OnchainJob>;
  openJob(args: OpenJobArgs): Promise<Hex>;
}

/** Real client: OPERATOR key, attribution-tagged, waits for the receipt. */
export function ketryxJobsClient(opts: {
  chainId: number;
  rpcUrl?: string;
  operatorPk: Hex;
  tag: string | undefined;
  address: Address;
}): KetryxJobsClient {
  const wallet = taggedWalletClient({ chainId: opts.chainId, privateKey: opts.operatorPk, tag: opts.tag, rpcUrl: opts.rpcUrl });
  const client = publicClientFor(opts.chainId, opts.rpcUrl);
  return {
    async readJob(jobId) {
      const j = await client.readContract({ address: opts.address, abi: ketryxJobsAbi, functionName: "getJob", args: [jobId] });
      return { status: j.status, commitDeadline: j.commitDeadline, revealDeadline: j.revealDeadline };
    },
    async openJob(a) {
      const hash = await wallet.writeContract({
        address: opts.address,
        abi: ketryxJobsAbi,
        functionName: "openJob",
        args: [a.jobId, a.specHash, a.requester, a.feeUsdt, a.paymentTx, a.maxWitnesses, a.commitDeadline, a.revealDeadline, a.seedCommit],
      } as never);
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error(`openJob reverted: ${hash}`);
      return hash;
    },
  };
}
