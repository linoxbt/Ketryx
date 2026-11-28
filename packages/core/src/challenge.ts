import { encodePacked, hexToBytes, keccak256, type Hex } from "viem";

/**
 * Crockford base32: no I, L, O or U, so a handwritten code can't be misread
 * as another valid code (SPEC §6.4).
 */
export const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function base32(bytes: Uint8Array, chars: number): string {
  let out = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5 && out.length < chars) {
      out += CROCKFORD[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
    if (out.length >= chars) break;
    buffer &= (1 << bits) - 1;
  }
  return out;
}

/**
 * Personal challenge code: base32(keccak256(seed ‖ agentId))[0..5], shown as
 * K + 1 char + hyphen + 4 chars, e.g. "K7-4QX2". Each witness on a job gets a
 * different code, so one person can't photograph for everyone.
 */
export function challengeCode(seed: Hex, agentId: bigint): string {
  const digest = hexToBytes(keccak256(encodePacked(["bytes32", "uint256"], [seed, agentId])));
  const c = base32(digest, 5);
  return `K${c[0]}-${c.slice(1)}`;
}

/**
 * Normalises a code read from a photo (by OCR or a person) for comparison:
 * uppercase, separators removed, and Crockford's look-alikes mapped
 * (O→0, I/L→1). The leading "K" is required.
 */
export function normalizeCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s\-_.·]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
}

export function codesMatch(expected: string, read: string): boolean {
  return normalizeCode(expected) === normalizeCode(read);
}
