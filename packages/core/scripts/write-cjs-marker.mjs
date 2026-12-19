// The package is "type": "module", so Node reads every .js under it as ESM. dist/cjs holds the CommonJS build for
// require(); this file makes Node read that folder as CommonJS.
import { writeFileSync } from "node:fs";

writeFileSync(new URL("../dist/cjs/package.json", import.meta.url), '{ "type": "commonjs" }\n');
