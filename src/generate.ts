// CLI entry point: parse flags -> plan() (the shared build pipeline) -> write one SVG + one DXF
// per machine-bed sheet, the assembled previews, and a manifest. The web viewer calls the same
// plan() so the cut files are identical whether generated here or downloaded from the browser.
//
// Run (Node 26+, native TypeScript): node src/generate.ts [--flag value ...]
// Examples:
//   node src/generate.ts
//   node src/generate.ts --count 1 --depth 90
//   node src/generate.ts --honeycomb --bedWidth 556 --bedHeight 280

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Params } from "./params.ts";
import { parseParams } from "./cli.ts";
import { plan } from "./plan.ts";

function main(): void {
  const p: Params = parseParams(process.argv.slice(2));
  const result = plan(p);

  // (Re)create the output dir and write every planned file.
  rmSync(p.outDir, { recursive: true, force: true });
  mkdirSync(p.outDir, { recursive: true });
  for (const f of result.files) writeFileSync(join(p.outDir, f.name), f.content);

  process.stdout.write(result.manifest);
  if (result.warnings.length) process.exitCode = 1;
}

main();
