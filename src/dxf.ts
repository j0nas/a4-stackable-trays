// Render a packed sheet to a minimal AutoCAD R12 DXF. Each closed contour becomes one
// closed POLYLINE on the "CUT" layer, in millimetres. y is flipped (bedH - y) with the
// identical transform used by the SVG writer, so SVG and DXF are pixel-for-pixel the same.

import type { Sheet } from "./layout.ts";
import type { Contour } from "./geometry.ts";

function code(g: number | string, value: number | string): string {
  return `${g}\n${value}\n`;
}

function polyline(c: Contour, bedH: number): string {
  let s = "";
  s += code(0, "POLYLINE");
  s += code(8, "CUT");
  s += code(66, 1); // vertices follow
  s += code(70, 1); // closed
  for (const p of c) {
    s += code(0, "VERTEX");
    s += code(8, "CUT");
    s += code(10, p.x.toFixed(4));
    s += code(20, (bedH - p.y).toFixed(4));
    s += code(30, "0.0");
  }
  s += code(0, "SEQEND");
  return s;
}

export function sheetToDxf(sheet: Sheet, _bedW: number, bedH: number): string {
  let body = "";
  for (const { part } of sheet.placements) {
    for (const c of [part.outer, ...part.holes]) body += polyline(c, bedH);
  }
  return code(0, "SECTION") + code(2, "ENTITIES") + body + code(0, "ENDSEC") + code(0, "EOF");
}
