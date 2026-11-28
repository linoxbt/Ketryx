import { readFileSync } from "node:fs";
import type { Abi, Hex } from "viem";

/** Reads a forge artifact from out/ (run `forge build` first). */
export function artifact(file: string, name: string): { abi: Abi; bytecode: Hex } {
  const json = JSON.parse(readFileSync(new URL(`../out/${file}/${name}.json`, import.meta.url), "utf8")) as {
    abi: Abi;
    bytecode: { object: Hex };
  };
  return { abi: json.abi, bytecode: json.bytecode.object };
}
