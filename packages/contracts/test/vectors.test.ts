import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VECTORS_PATH, buildVectors } from "../vectors/vectors.js";

describe("cross-language vectors", () => {
  it("the committed fixture still matches @ketryx/core (regenerate with `pnpm --filter @ketryx/contracts vectors`)", async () => {
    const committed = JSON.parse(readFileSync(VECTORS_PATH, "utf8"));
    expect(await buildVectors()).toEqual(committed);
  });
});
