/**
 * Local end-to-end run on Anvil (chain id 42220), through the same TypeScript code the
 * API and workers will use. One job, start to finish:
 *
 *   deploy (tagged) → openJob → committed-seed draw → assign → witnesses sign EIP-712
 *   commitments → relay → reveal → finalize → cNGN payout to each witness's own wallet
 *
 * Then checks every transaction carries the attribution tag, and that the constructor
 * arguments survived the tag suffix appended to the deployment's init code.
 *
 *   pnpm --filter @ketryx/contracts build && pnpm --filter @ketryx/contracts e2e
 */
import { spawn } from "node:child_process";
import { verifyTx } from "@celo/attribution-tags";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { getAddress, type Address, type Hex } from "viem";
import {
  JOB_CATALOGUE,
  challengeCode,
  commitTypedData,
  deriveSeed,
  drawOrder,
  evidenceCommitment,
  manifestHash,
  poolHash,
  randomBytes32,
  reportHash,
  seedCommit,
  specHash,
  type Manifest,
} from "@ketryx/core";
import { CELO_MAINNET, deployTagged, publicClientFor, taggedWalletClient } from "@ketryx/chain";
import { artifact } from "../deploy/artifacts.js";

const PORT = 8546;
const RPC = `http://127.0.0.1:${PORT}`;
const TAG = "ketryx_e2e";
// Throwaway keys, funded on the local chain below.
const DEPLOYER_PK: Hex = generatePrivateKey();
const OPERATOR_PK: Hex = generatePrivateKey();
const SETTLER_PK: Hex = generatePrivateKey();

const step = (msg: string) => console.log(`• ${msg}`);
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

const anvil = spawn(
  new URL("../node_modules/.bin/anvil", import.meta.url).pathname,
  ["--chain-id", String(CELO_MAINNET), "--port", String(PORT), "--silent"],
  { stdio: "inherit" },
);
const stopAnvil = () => anvil.kill("SIGTERM");
process.on("exit", stopAnvil);

const client = publicClientFor(CELO_MAINNET, RPC);
for (let i = 0; ; i++) {
  try {
    await client.getBlockNumber();
    break;
  } catch {
    if (i > 50) throw new Error("anvil did not start");
    await new Promise((r) => setTimeout(r, 100));
  }
}

const tagged = (pk: Hex) => taggedWalletClient({ chainId: CELO_MAINNET, privateKey: pk, tag: TAG, rpcUrl: RPC });
const deployer = tagged(DEPLOYER_PK);
const operator = tagged(OPERATOR_PK);
const settler = tagged(SETTLER_PK);
for (const w of [deployer, operator, settler]) {
  await client.request({
    method: "anvil_setBalance" as never,
    params: [w.account.address, "0x56BC75E2D63100000"] as never, // 100 CELO
  });
}
const hashes: Hex[] = [];
async function send(p: Promise<Hex>): Promise<Hex> {
  const hash = await p;
  const r = await client.waitForTransactionReceipt({ hash });
  assert(r.status === "success", `tx reverted: ${hash}`);
  hashes.push(hash);
  return hash;
}

try {
  // ---------------------------------------------------------------- deploy
  const registryArt = artifact("Mocks.sol", "MockSelfRegistry");
  const cngnArt = artifact("Mocks.sol", "MockCNGN");
  const jobsArt = artifact("KetryxJobs.sol", "KetryxJobs");

  const deploy = async (a: ReturnType<typeof artifact>, args: readonly unknown[]): Promise<Address> => {
    const hash = await send(deployTagged(deployer, { abi: a.abi, bytecode: a.bytecode, args }));
    return (await client.getTransactionReceipt({ hash })).contractAddress!;
  };
  const registry = await deploy(registryArt, []);
  const cngn = await deploy(cngnArt, []);
  const jobs = await deploy(jobsArt, [
    deployer.account.address,
    operator.account.address,
    cngn,
    registry,
    settler.account.address,
  ]);
  const read = <T>(functionName: string, args: readonly unknown[] = []) =>
    client.readContract({ address: jobs, abi: jobsArt.abi, functionName, args } as never) as Promise<T>;

  const same = (a: Address, b: Address) => a.toLowerCase() === b.toLowerCase();
  const [onSettler, onCngn, onSelf] = await Promise.all([read<Address>("settler"), read<Address>("CNGN"), read<Address>("SELF")]);
  assert(same(onSettler, settler.account.address), `settler arg intact after tag suffix (${onSettler})`);
  assert(same(onCngn, cngn), `cNGN arg intact (${onCngn} vs ${cngn})`);
  assert(same(onSelf, registry), `registry arg intact (${onSelf} vs ${registry})`);
  step(`deployed KetryxJobs at ${jobs} with a tagged tx; constructor args intact`);

  // ------------------------------------------------------- witness agents
  // Four Self agents. Agent 103 is a second agent of agent 101's passport.
  const witnesses = [101n, 102n, 103n, 104n].map((agentId, i) => {
    const key = generatePrivateKey();
    return {
      agentId,
      key,
      address: privateKeyToAccount(key).address,
      nullifier: i === 2 ? 9001n : 9001n + BigInt(i),
      wallet: getAddress(`0x${(i + 1).toString(16).padStart(40, "a")}`),
    };
  });
  for (const w of witnesses) {
    await send(
      deployer.writeContract({
        address: registry,
        abi: registryArt.abi,
        functionName: "setAgent",
        args: [w.agentId, w.address, w.nullifier, w.wallet, true],
      } as never),
    );
  }
  step("registered 4 witness agents (2 share a passport) in the mock Self registry");

  // ------------------------------------------------------------- open job
  const spec = JOB_CATALOGUE.SHOP_EXISTS;
  const jobId = randomBytes32();
  const serverSeed = randomBytes32();
  const now = BigInt(Math.floor(Date.now() / 1000));
  const openHash = await send(
    operator.writeContract({
      address: jobs,
      abi: jobsArt.abi,
      functionName: "openJob",
      args: [
        jobId,
        specHash({ type: spec.type, target: { lat: 8.4939, lng: 8.5157, name: "Ade Stores" } }),
        deployer.account.address,
        spec.priceUsdt,
        randomBytes32(), // the x402 settlement tx hash in production
        spec.maxWitnesses,
        now + 3600n,
        now + 7200n,
        seedCommit(serverSeed),
      ],
    } as never),
  );
  const openBlock = (await client.getTransactionReceipt({ hash: openHash })).blockNumber;
  step(`opened ${spec.type} job, seed committed in block ${openBlock}`);

  // ----------------------------------------------------------------- draw
  await client.request({ method: "anvil_mine" as never, params: ["0x2"] as never });
  const { hash: blockHash } = await client.getBlock({ blockNumber: openBlock + 2n });
  const seed = deriveSeed(serverSeed, blockHash!, jobId);
  const order = drawOrder(seed, witnesses);
  assert(order.length === 3, "draw keeps one agent per human");
  const drawn = order.slice(0, spec.witnesses);
  await send(
    operator.writeContract({
      address: jobs,
      abi: jobsArt.abi,
      functionName: "assign",
      args: [jobId, drawn.map((w) => w.agentId), serverSeed, poolHash(witnesses.map((w) => w.agentId))],
    } as never),
  );
  step(`drew agents ${drawn.map((w) => w.agentId).join(", ")} from the committed seed and assigned them`);

  // ------------------------------------------------- commit (EIP-712) + relay
  const submissions = [];
  for (const w of drawn) {
    const code = challengeCode(seed, w.agentId);
    const manifest: Manifest = {
      jobId,
      agentId: w.agentId.toString(),
      code,
      checklist: { open: true, nameSeen: "Ade Stores" },
      photos: [
        {
          role: "code",
          sha256: randomBytes32().slice(2),
          bytes: 400_000,
          capturedAt: new Date().toISOString(),
          lat: 8.494,
          lng: 8.5158,
          accuracyM: 9,
        },
      ],
      device: { platform: "android" },
      submittedAt: new Date().toISOString(),
    };
    const mHash = manifestHash(manifest);
    const salt = randomBytes32();
    const commitment = evidenceCommitment(mHash, salt, w.agentId);
    const deadline = now + 3000n;
    const signature = await privateKeyToAccount(w.key).signTypedData(
      commitTypedData(CELO_MAINNET, jobs, { jobId, agentId: w.agentId, commitment, deadline }),
    );
    await send(
      operator.writeContract({
        address: jobs,
        abi: jobsArt.abi,
        functionName: "commitEvidence",
        args: [jobId, w.agentId, commitment, deadline, signature],
      } as never),
    );
    submissions.push({ w, code, mHash, salt });
  }
  step(`committed evidence for both witnesses (codes ${submissions.map((s) => s.code).join(", ")})`);

  // --------------------------------------------------- reveal + finalize
  for (const s of submissions) {
    await send(
      operator.writeContract({
        address: jobs,
        abi: jobsArt.abi,
        functionName: "revealEvidence",
        args: [jobId, s.w.agentId, s.mHash, s.salt],
      } as never),
    );
  }
  const report = { jobId, verdict: "CONFIRMED", agreementScore: 0.91, witnesses: drawn.map((w) => w.agentId.toString()) };
  await send(
    operator.writeContract({
      address: jobs,
      abi: jobsArt.abi,
      functionName: "finalize",
      args: [jobId, 1, reportHash(report)],
    } as never),
  );
  step("revealed both manifests and finalized CONFIRMED");

  // --------------------------------------------------------------- payout
  const perWitnessCngn = (spec.perWitnessUsdt * 1440n * 10n ** 6n) / 10n ** 6n; // ≈ ₦1,440 per USD₮
  const total = perWitnessCngn * BigInt(drawn.length);
  await send(
    deployer.writeContract({
      address: cngn,
      abi: cngnArt.abi,
      functionName: "mint",
      args: [settler.account.address, total],
    } as never),
  );
  await send(
    settler.writeContract({ address: cngn, abi: cngnArt.abi, functionName: "approve", args: [jobs, total] } as never),
  );
  await send(
    operator.writeContract({
      address: jobs,
      abi: jobsArt.abi,
      functionName: "payout",
      args: [jobId, drawn.map((w) => w.agentId), drawn.map(() => perWitnessCngn)],
    } as never),
  );
  for (const w of drawn) {
    const bal = (await client.readContract({
      address: cngn,
      abi: cngnArt.abi,
      functionName: "balanceOf",
      args: [w.wallet],
    } as never)) as bigint;
    assert(bal === perWitnessCngn, `witness ${w.agentId} wallet received cNGN`);
  }
  const job = await read<{ status: number; verdict: number }>("getJob", [jobId]);
  assert(job.status === 5 && job.verdict === 1, "job Settled with verdict Confirmed");
  step(`paid ${Number(perWitnessCngn) / 1e6} cNGN to each witness's own wallet; job Settled`);

  // ----------------------------------------------------------- attribution
  let untagged = 0;
  for (const hash of hashes) {
    const r = await verifyTx({ client, hash });
    if (!r?.codes.includes(TAG)) {
      untagged++;
      const tx = await client.getTransaction({ hash });
      console.log(`  untagged: ${hash} to=${tx.to ?? "(create)"} input ends ${tx.input.slice(-40)}`);
    }
  }
  assert(untagged === 0, `${untagged} of ${hashes.length} transactions untagged`);
  step(`all ${hashes.length} transactions carry the "${TAG}" attribution tag`);
  console.log("\nE2E PASS");
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  stopAnvil();
}
