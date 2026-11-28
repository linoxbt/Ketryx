import { seedCommit } from "@ketryx/core";
import { unseal } from "@ketryx/server";
import type { Hex } from "viem";

export { geohashEncode } from "@ketryx/core";

/** The sealed server seed opens with the job's key and matches the committed hash. */
export function unsealCheck(sealed: string, kek: string, jobId: string, commit: string): boolean {
  return seedCommit(unseal(sealed, kek, jobId) as Hex) === commit;
}
