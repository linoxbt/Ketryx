/**
 * Attribution check (SPEC §17): every Ketryx transaction must carry KETRYX_TAG.
 *
 *   pnpm verify-tags 0xHASH [0xHASH …]
 *   pnpm verify-tags --file hashes.txt      one hash per line
 *
 * Exits 1 if any transaction is untagged or carries a different code.
 * Phase 6 runs this in CI over every hash in the audit log.
 */
import { readFileSync } from "node:fs";
import { verifyTx } from "@celo/attribution-tags";
import { assertAttributionTag, publicClientFor } from "@ketryx/chain";
import { arg, chainIdFromArgs, loadEnv } from "./env.js";

loadEnv();
const tag = process.env.KETRYX_TAG;
assertAttributionTag(tag);

const file = arg("file");
const hashes = (file ? readFileSync(file, "utf8").split(/\s+/) : process.argv.slice(2)).filter((h) =>
  /^0x[0-9a-fA-F]{64}$/.test(h),
) as `0x${string}`[];
if (hashes.length === 0) {
  console.error("No transaction hashes given.");
  process.exit(2);
}

const client = publicClientFor(chainIdFromArgs());
let bad = 0;
for (const hash of hashes) {
  const result = await verifyTx({ client, hash }).catch((e: Error) => e);
  const codes = result instanceof Error ? null : (result?.codes ?? null);
  const ok = codes?.includes(tag) ?? false;
  if (!ok) bad++;
  console.log(`${ok ? "OK  " : "FAIL"} ${hash} ${result instanceof Error ? result.message : codes ? codes.join(",") : "untagged"}`);
}
console.log(`\n${hashes.length - bad}/${hashes.length} tagged with "${tag}"`);
process.exitCode = bad ? 1 : 0;
