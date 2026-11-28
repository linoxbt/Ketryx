import { writeFileSync } from "node:fs";
import { VECTORS_PATH, buildVectors } from "./vectors.js";

const vectors = await buildVectors();
writeFileSync(VECTORS_PATH, `${JSON.stringify(vectors, null, 2)}\n`);
console.log(`wrote ${VECTORS_PATH.pathname}`);
