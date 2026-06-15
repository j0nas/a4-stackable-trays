// CLI flag parsing for the generator. Node-only (uses node:util); kept out of params.ts so
// the browser viewer can import the pure parameter model.
import { parseArgs } from "node:util";
import { type Orientation, type Params, defaults, numericKeys } from "./params.ts";

export function parseParams(argv: string[]): Params {
  const options: Record<string, { type: "string" }> = {};
  for (const k of numericKeys) options[k] = { type: "string" };
  options["outDir"] = { type: "string" };
  options["orientation"] = { type: "string" };
  // Convenience preset for cutting on the honeycomb panel instead of the slats.
  const boolOptions = { honeycomb: { type: "boolean" } } as const;

  const parsed = parseArgs({
    args: argv,
    options: { ...options, ...boolOptions },
    allowPositionals: false,
  });
  const values = parsed.values as Record<string, string | boolean | undefined>;

  const p: Params = { ...defaults };
  for (const k of numericKeys) {
    const raw = values[k];
    if (typeof raw === "string") {
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new Error(`--${k} must be a number, got "${raw}"`);
      (p[k] as number) = n;
    }
  }
  if (typeof values["outDir"] === "string") p.outDir = values["outDir"];
  const orient = values["orientation"];
  if (typeof orient === "string") {
    if (orient !== "portrait" && orient !== "landscape") {
      throw new Error(`--orientation must be "portrait" or "landscape", got "${orient}"`);
    }
    p.orientation = orient as Orientation;
  }
  if (values["honeycomb"]) {
    p.bedWidth = 556;
    p.bedHeight = 280;
  }
  return p;
}
