import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM sealing for secrets at rest: server seeds, witness agent keys,
 * reveal salts, Textile claim tokens (SPEC §14). `aad` binds a ciphertext to
 * its row (e.g. the jobId), so a sealed value copied to another row won't open.
 *
 * Format: "v1." + base64url(iv[12] ‖ ciphertext ‖ tag[16])
 */
function key(keyHex: string): Buffer {
  const k = Buffer.from(keyHex.replace(/^0x/, ""), "hex");
  if (k.length !== 32) throw new Error("KEY_ENCRYPTION_KEY must be 32 bytes of hex");
  return k;
}

export function seal(plaintext: string, keyHex: string, aad: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(keyHex), iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return `v1.${Buffer.concat([iv, ct, cipher.getAuthTag()]).toString("base64url")}`;
}

export function unseal(sealed: string, keyHex: string, aad: string): string {
  if (!sealed.startsWith("v1.")) throw new Error("unknown sealed format");
  const raw = Buffer.from(sealed.slice(3), "base64url");
  if (raw.length < 12 + 16) throw new Error("sealed value too short");
  const decipher = createDecipheriv("aes-256-gcm", key(keyHex), raw.subarray(0, 12));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(raw.subarray(raw.length - 16));
  return Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]).toString("utf8");
}
