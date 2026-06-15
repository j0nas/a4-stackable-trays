// Debug: render each nominal panel to its own SVG, fit to its bbox, thick stroke.
import { mkdirSync, writeFileSync } from "node:fs";
import { defaults } from "../src/params.ts";
import { buildTray } from "../src/tray.ts";
import { bbox, translatePart, offsetPart, type Part } from "../src/geometry.ts";

const { parts } = buildTray(defaults);
const list: Part[] = [parts.base, parts.side, parts.back, parts.frontL, parts.frontR];
mkdirSync("dbg", { recursive: true });

for (const raw of list) {
  const part = offsetPart(raw, defaults.kerf / 2);
  const b = bbox(part);
  const pad = 10;
  const w = b.maxX - b.minX + 2 * pad;
  const h = b.maxY - b.minY + 2 * pad;
  const p = translatePart(part, -b.minX + pad, -b.minY + pad);
  const path = (c: { x: number; y: number }[]) =>
    c.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(2)},${(h - q.y).toFixed(2)}`).join(" ") + " Z";
  const d = [p.outer, ...p.holes].map(path).join(" ");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}"><path d="${d}" fill="none" stroke="red" stroke-width="0.8"/></svg>\n`;
  writeFileSync(`dbg/${raw.name}.svg`, svg);
  console.log(`${raw.name}: ${(b.maxX - b.minX).toFixed(1)} x ${(b.maxY - b.minY).toFixed(1)} mm`);
}
