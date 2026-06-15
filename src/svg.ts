// Render a packed sheet to an mm-accurate SVG. y is flipped (bedH - y) so the build's
// y-up coordinates display the right way up; the DXF writer applies the identical flip.

import type { Sheet } from "./layout.ts";
import type { Contour } from "./geometry.ts";

const CUT_COLOR = "#ff0000";
const STROKE_MM = 0.1;

function contourPath(c: Contour, bedH: number): string {
  const d = c
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(3)},${(bedH - p.y).toFixed(3)}`)
    .join(" ");
  return `${d} Z`;
}

export function sheetToSvg(sheet: Sheet, bedW: number, bedH: number): string {
  const paths: string[] = [];
  for (const { part } of sheet.placements) {
    const contours = [part.outer, ...part.holes];
    const d = contours.map((c) => contourPath(c, bedH)).join(" ");
    paths.push(
      `  <path d="${d}" fill="none" stroke="${CUT_COLOR}" stroke-width="${STROKE_MM}" vector-effect="non-scaling-stroke"/>`,
    );
  }
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${bedW}mm" height="${bedH}mm" ` +
      `viewBox="0 0 ${bedW} ${bedH}">`,
    `  <!-- units: mm. cut lines: ${CUT_COLOR}. -->`,
    ...paths,
    `</svg>`,
    ``,
  ].join("\n");
}
