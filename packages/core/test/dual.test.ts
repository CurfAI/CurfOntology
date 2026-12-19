import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as esm from "../src/index.js";

// `npm run build` writes the CommonJS build next to the ESM one; a consumer that still uses require() gets it.
const cjsFile = fileURLToPath(new URL("../dist/cjs/index.js", import.meta.url));

describe.skipIf(!existsSync(cjsFile))("the CommonJS build", () => {
  it("exports what the ESM build exports", () => {
    const cjs = createRequire(import.meta.url)(cjsFile) as Record<string, unknown>;
    expect(Object.keys(cjs).sort()).toEqual(Object.keys(esm).sort());
    expect(typeof cjs.closeValues).toBe("function");
  });
});
