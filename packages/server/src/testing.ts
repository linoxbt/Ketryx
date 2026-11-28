import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { createDb, runMigrations } from "./db/client.js";

/**
 * A fresh, migrated Postgres database per test file (parallel-safe).
 * TEST_DATABASE_URL must point at a server where the role can CREATE DATABASE.
 * Local default: the role/database created in the README's "Develop" section.
 */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://ketryx:ketryx@127.0.0.1:5432/ketryx_test";

export async function createTestDb() {
  const name = `ketryx_t_${randomBytes(5).toString("hex")}`;
  const admin = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} });
  await admin.unsafe(`CREATE DATABASE ${name}`);
  const url = new URL(TEST_DATABASE_URL);
  url.pathname = `/${name}`;
  const handle = createDb(url.toString(), { max: 5 });
  await runMigrations(handle.db);
  return {
    url: url.toString(),
    ...handle,
    async drop() {
      await handle.close();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end({ timeout: 5 });
    },
  };
}
