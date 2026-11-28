/**
 * Canonical JSON: object keys sorted by UTF-16 code unit order, no whitespace,
 * undefined object members dropped. The same value always serialises to the same
 * bytes, so hashes of manifests, specs and reports can be recomputed by anyone.
 *
 * Rejected (throws): undefined/functions/symbols inside arrays or at the top level,
 * bigint (encode as a decimal string), non-finite numbers, non-plain objects.
 */
export function canonicalJSON(value: unknown): string {
  return encode(value, "$");
}

function encode(value: unknown, path: string): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "string":
      return JSON.stringify(value);
    case "number":
      if (!Number.isFinite(value)) throw new TypeError(`canonicalJSON: non-finite number at ${path}`);
      return JSON.stringify(value);
    case "bigint":
      throw new TypeError(`canonicalJSON: bigint at ${path}; encode it as a decimal string`);
    case "object": {
      if (Array.isArray(value)) {
        return `[${value.map((v, i) => encode(v, `${path}[${i}]`)).join(",")}]`;
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        throw new TypeError(`canonicalJSON: non-plain object at ${path}`);
      }
      const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${encode(v, `${path}.${k}`)}`).join(",")}}`;
    }
    default:
      throw new TypeError(`canonicalJSON: unsupported ${typeof value} at ${path}`);
  }
}
