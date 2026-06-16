// Shared, browser-safe build pipeline: Params -> validated tray -> kerf-compensated, globally
// packed sheets -> ready-to-cut SVG/DXF strings + assembled previews + a manifest, plus layout
// stats. Both the Node CLI (generate.ts, which writes the files to disk) and the web viewer
// (which offers them as downloads) call plan(), so the cut files can never drift from the model.
//
// All parts from all `count` trays are packed together in ONE nesting pass, so off-cuts from one
// tray's parts get filled by another's — the batch packs tighter than trays packed individually.

import { derive, type Derived, type Params } from "./params.ts";
import { buildTray, type TrayMeta } from "./tray.ts";
import { bbox, contoursIntersect, normalize, offsetPart, size, type Part } from "./geometry.ts";
import { pack, type Sheet } from "./layout.ts";
import { sheetToSvg } from "./svg.ts";
import { sheetToDxf } from "./dxf.ts";
import { previewSvg } from "./preview.ts";

export type PlanFile = { name: string; content: string; mime: string };
// cutW/cutH = the stock rectangle (parts' bounding box) to cut from larger stock for this sheet.
export type SheetStat = { index: number; parts: number; cutW: number; cutH: number; pct: number };
export type PlanStats = {
  sheetCount: number;
  totalParts: number;
  utilizationPct: number;
  perSheet: SheetStat[];
};
export type PlanResult = {
  params: Params;
  derived: Derived;
  meta: TrayMeta;
  sheets: Sheet[];
  files: PlanFile[];
  manifest: string;
  warnings: string[];
  stats: PlanStats;
};

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

// Safety net for the packer + compaction: no two placed parts may overlap on a sheet. Checked at
// the polygon level (a bbox test would false-positive on validly interlocked parts), with a bbox
// quick-reject so it stays cheap.
function assertNoOverlaps(sheets: Sheet[]): void {
  for (let s = 0; s < sheets.length; s++) {
    const pls = sheets[s]!.placements;
    const boxes = pls.map((p) => bbox(p.part));
    for (let i = 0; i < pls.length; i++) {
      for (let j = i + 1; j < pls.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        if (a.maxX <= b.minX || b.maxX <= a.minX || a.maxY <= b.minY || b.maxY <= a.minY) continue;
        assert(
          !contoursIntersect(pls[i]!.part.outer, pls[j]!.part.outer),
          `parts overlap on sheet ${s + 1}`,
        );
      }
    }
  }
}

// Geometry sanity checks: the joints that must agree in count to assemble.
function runAsserts(meta: TrayMeta): void {
  assert(meta.feetPerSide === meta.socketsPerSide, "feet count must equal socket count per side");
  assert(meta.feetPerSide === 2, "expected 2 feet/sockets per side wall");
  assert(
    meta.sideNotches === meta.baseLongFingers,
    "side wall notches must match base long-edge fingers",
  );
  assert(
    meta.frontNotchesL + meta.frontNotchesR === meta.baseFrontFingers,
    "front-half notches must match the base front-edge fingers (outside the grab opening)",
  );
  assert(
    meta.backNotches === meta.baseBackFingers,
    "back wall notches must match base back-edge fingers",
  );
  assert(meta.baseLongFingers >= 2, "expected at least 2 fingers along the base long edge");
  assert(meta.baseFrontFingers >= 2, "expected fingers on both sides of the grab opening");
  assert(meta.grab.bottomW > 0, "grab opening must have positive width");
  assert(
    meta.cornerW.count % 2 === 1 && meta.cornerF.count % 2 === 1,
    "corner finger counts must be odd",
  );
  for (let i = 0; i < meta.footRanges.length; i++) {
    const f = meta.footRanges[i]!;
    const s = meta.socketRanges[i]!;
    assert(
      Math.abs(f[0] - s[0]) < 1e-6 && Math.abs(f[1] - s[1]) < 1e-6,
      "foot/socket x-ranges must align",
    );
  }
}

const fmt = (n: number): string => n.toFixed(1);

function buildManifest(
  p: Params,
  d: Derived,
  meta: TrayMeta,
  onTray: Part[],
  totalParts: number,
  stats: PlanStats,
  warnings: string[],
): string {
  const lines: string[] = [];
  lines.push(`Stackable A4 paper trays — laser-cut layout`);
  lines.push(`============================================`);
  lines.push(``);
  lines.push(`Trays:            ${p.count}`);
  lines.push(
    `Orientation:      ${p.orientation} (A4 ${p.a4Width}x${p.a4Length} mm, ${p.clearance} mm clearance all sides)`,
  );
  lines.push(`Material:         ${p.thickness} mm (kerf ${p.kerf} mm, slot fit ${p.slotFit} mm)`);
  lines.push(
    `Finger overhang:  ${
      p.tabProud
        ? `${p.tabProud} mm proud — sand the nubs flush after assembly`
        : `0 mm — fingers flush`
    }`,
  );
  lines.push(
    `Edge rounding:    ${
      p.edgeRadius
        ? `${p.edgeRadius} mm on the front rim — scoop/sockets opened for sanding`
        : `0 mm — sharp corners`
    }`,
  );
  lines.push(`Interior (WxDxH): ${fmt(d.iw)} x ${fmt(d.id)} x ${fmt(d.wallHeight)} mm`);
  lines.push(`Usable depth:     ${fmt(p.depth)} mm above the base`);
  lines.push(
    `Front lip:        ${fmt(p.frontHeight)} mm  (stacked front opening ~${fmt(d.wallHeight - p.frontHeight)} mm)`,
  );
  lines.push(
    `Stacking:         2 feet/side, ${fmt(meta.footWidth)} mm wide x ${fmt(p.footHeight)} mm into matching sockets`,
  );
  lines.push(
    `Bed:              ${p.bedWidth} x ${p.bedHeight} mm  (margin ${p.margin}, gap ${p.partGap})`,
  );
  lines.push(``);
  lines.push(`Joints:`);
  lines.push(
    `  finger width:   ${p.fingerWidth} mm corners, ${p.baseTabWidth} mm base-to-wall (targets; actual counts below)`,
  );
  lines.push(
    `  corner fingers: ${meta.cornerW.count} (sides<->back), ${meta.cornerF.count} (sides<->front)`,
  );
  lines.push(
    `  base fingers:   ${meta.baseLongFingers} per long edge, ${meta.baseBackFingers} back / ${meta.baseFrontFingers} front (split by the grab opening)`,
  );
  lines.push(
    `  grab channel:   front split in two; opening ~${fmt(meta.grab.bottomW)}-${fmt(meta.grab.topW)} mm wide, floor scoop ${fmt(meta.grab.depth)} mm deep`,
  );
  lines.push(``);
  lines.push(`Parts per tray (cut size incl. tabs):`);
  for (const part of onTray) {
    const s = size(normalize(offsetPart(part, p.kerf / 2)));
    lines.push(`    ${part.name.padEnd(8)} ${fmt(s.w)} x ${fmt(s.h)} mm`);
  }
  lines.push(``);
  lines.push(`Total parts:      ${totalParts}  (${p.count} x 6)`);
  lines.push(
    `Sheets produced:  ${stats.sheetCount}  (MaxRects nesting) -> sheet-N.svg + sheet-N.dxf`,
  );
  lines.push(``);
  lines.push(
    `Stock to cut (break your stock into these rectangles, ~10 mm oversize for the laser edge):`,
  );
  for (const s of stats.perSheet) {
    lines.push(
      `  sheet-${s.index}: ${Math.ceil(s.cutW)} x ${Math.ceil(s.cutH)} mm  (${s.parts} parts, ~${s.pct.toFixed(0)}% of full bed)`,
    );
  }
  lines.push(`  (each rectangle must still fit the ${p.bedWidth} x ${p.bedHeight} mm laser bed.)`);
  lines.push(
    `Material use:     ${stats.utilizationPct.toFixed(0)}% of ${stats.sheetCount} full sheet(s) used by part footprints`,
  );
  lines.push(``);
  lines.push(
    `Previews:         preview-single.svg + preview-stack.svg  (assembled view, not for cutting)`,
  );
  lines.push(``);
  if (warnings.length) {
    lines.push(`WARNINGS:`);
    for (const w of warnings) lines.push(`  ! ${w}`);
  } else {
    lines.push(`No fit warnings — every part fits the bed.`);
  }
  lines.push(``);
  return lines.join("\n");
}

export function plan(p: Params): PlanResult {
  const d = derive(p);
  const { parts, meta } = buildTray(p); // validates params (throws on invalid combos)
  runAsserts(meta);

  // One tray = base + 2 sides + back + 2 front halves. Replicate for the requested count.
  const onTray: Part[] = [
    parts.base,
    { ...parts.side, name: "side-L" },
    { ...parts.side, name: "side-R" },
    parts.back,
    parts.frontL,
    parts.frontR,
  ];
  const nominalAll: Part[] = [];
  for (let t = 0; t < p.count; t++) {
    for (const part of onTray) nominalAll.push({ ...part, name: `t${t + 1}-${part.name}` });
  }

  // Kerf compensation, then pack EVERY tray's parts together in one global nesting.
  const compensated = nominalAll.map((part) => offsetPart(part, p.kerf / 2));
  const { sheets, warnings } = pack(compensated, p.bedWidth, p.bedHeight, p.margin, p.partGap);
  assertNoOverlaps(sheets);

  const files: PlanFile[] = [];
  sheets.forEach((sheet, i) => {
    files.push({
      name: `sheet-${i + 1}.svg`,
      content: sheetToSvg(sheet, p.bedWidth, p.bedHeight),
      mime: "image/svg+xml",
    });
    files.push({
      name: `sheet-${i + 1}.dxf`,
      content: sheetToDxf(sheet, p.bedWidth, p.bedHeight),
      mime: "application/dxf",
    });
  });
  files.push({
    name: "preview-single.svg",
    content: previewSvg(parts, p, d, 1, "Assembled tray (single)"),
    mime: "image/svg+xml",
  });
  files.push({
    name: "preview-stack.svg",
    content: previewSvg(parts, p, d, p.count, `Stacked (${p.count} trays)`),
    mime: "image/svg+xml",
  });

  const perSheet: SheetStat[] = sheets.map((s, i) => {
    // Tight bounding box of the parts on this sheet = the stock rectangle to cut from larger stock.
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pl of s.placements) {
      const b = bbox(pl.part);
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    const cutW = maxX - minX;
    const cutH = maxY - minY;
    return {
      index: i + 1,
      parts: s.placements.length,
      cutW,
      cutH,
      pct: ((cutW * cutH) / (p.bedWidth * p.bedHeight)) * 100,
    };
  });
  const partFootprint = sheets.reduce(
    (sum, s) => sum + s.placements.reduce((a, pl) => a + size(pl.part).w * size(pl.part).h, 0),
    0,
  );
  const stockArea = sheets.length * p.bedWidth * p.bedHeight;
  const stats: PlanStats = {
    sheetCount: sheets.length,
    totalParts: compensated.length,
    utilizationPct: stockArea > 0 ? (partFootprint / stockArea) * 100 : 0,
    perSheet,
  };

  const manifest = buildManifest(p, d, meta, onTray, compensated.length, stats, warnings);
  files.push({ name: "manifest.txt", content: manifest, mime: "text/plain" });

  return { params: p, derived: d, meta, sheets, files, manifest, warnings, stats };
}
