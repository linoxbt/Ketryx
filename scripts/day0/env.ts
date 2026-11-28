import { existsSync } from "node:fs";
import { resolve } from "node:path";

/** Loads ./.env if present (Node 22 built-in). Never commit .env. */
export function loadEnv(): void {
  const path = resolve(process.cwd(), ".env");
  if (existsSync(path)) process.loadEnvFile(path);
}

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (see .env.example)`);
  return v;
}

export const chainIdFromArgs = (): number => Number(arg("chain") ?? process.env.CHAIN_ID ?? 42220);
