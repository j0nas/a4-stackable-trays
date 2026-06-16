// Orient, pack and paginate parts onto machine-bed-sized sheets to minimise material waste.
//
// Uses the MAXIMAL RECTANGLES algorithm (Jukka Jylänki, "A Thousand Ways to Pack the Bin"),
// the standard high-quality heuristic for 2D rectangle bin packing. Each bin keeps a list of
// maximal free rectangles; a part is placed into the free rectangle that scores best under a
// chosen rule, then the overlapped free rectangles are split and pruned. We run five placement
// rules — the four classic ones (best short-side / long-side / area fit, bottom-left) plus a
// "compact" rule that minimises the growth of the placed parts' bounding box — across several
// decreasing sort orders.
//
// Because each sheet is cut as its own stock rectangle (the bounding box of its parts), the cost
// we minimise is: (1) the number of sheets, then (2) the TOTAL stock area = sum of those bounding
// boxes. So among all candidate layouts we keep the one with the fewest sheets and the tightest
// total rectangle area — e.g. it stands the back wall up beside the base rather than laying it
// flat, which would needlessly widen the sheet. Parts pack by bounding box and may rotate 90°.
//
// MaxRects is bbox-only, so it leaves a full bounding-box+gap of air around each part even where
// the real OUTLINES could interlock. A final true-shape compaction pass (compact(), below) then
// slides each part toward the sheet origin until its actual outline meets a neighbour or the
// border — letting concave features mesh (a side wall's feet drop into the base's finger gaps) and
// shrinking the stock rectangle further. Coordinates stay y-up here; the y-flip happens in writers.

import {
  type Contour,
  type Part,
  bbox,
  dedupe,
  normalize,
  rotate90Part,
  size,
  slideDistance,
  translatePart,
} from "./geometry.ts";

export type Placement = { part: Part }; // part already translated into sheet coordinates
export type Sheet = { placements: Placement[]; usedW: number; usedH: number };
export type PackResult = { sheets: Sheet[]; warnings: string[] };

const EPS = 1e-6;

// An oriented part: `w`/`h` are the padded footprint (part bbox + inter-part gap); `aw`/`ah` are
// the real part extent (used to report the actually-occupied area).
type Sized = { part: Part; w: number; h: number; aw: number; ah: number };
type Rect = { x: number; y: number; w: number; h: number };
// extentX/extentY track the parts' max reach in usable coords (for the "compact" rule).
type Bin = {
  free: Rect[];
  placements: Placement[];
  usedW: number;
  usedH: number;
  extentX: number;
  extentY: number;
};
type Job = { name: string; opts: Sized[]; area: number; maxSide: number; w0: number; h0: number };

// Both orientations of a part that fit the usable area, with the gap folded into the footprint.
function orientations(part: Part, usableW: number, usableH: number, gap: number): Sized[] {
  const variants = [normalize(part), normalize(rotate90Part(part))];
  const out: Sized[] = [];
  for (const v of variants) {
    const s = size(v);
    if (s.w + gap <= usableW + EPS && s.h + gap <= usableH + EPS) {
      out.push({ part: v, w: s.w + gap, h: s.h + gap, aw: s.w, ah: s.h });
    }
  }
  return out;
}

const HEURISTICS = ["bssf", "blsf", "baf", "bl", "compact"] as const;
type Heuristic = (typeof HEURISTICS)[number];

// Lower score is better. Returns [primary, secondary] or null if (w,h) does not fit free rect f.
function score(
  f: Rect,
  w: number,
  h: number,
  h2: Exclude<Heuristic, "compact">,
): [number, number] | null {
  if (w > f.w + EPS || h > f.h + EPS) return null;
  const dw = f.w - w;
  const dh = f.h - h;
  switch (h2) {
    case "bssf":
      return [Math.min(dw, dh), Math.max(dw, dh)]; // best short-side fit
    case "blsf":
      return [Math.max(dw, dh), Math.min(dw, dh)]; // best long-side fit
    case "baf":
      return [f.w * f.h - w * h, Math.min(dw, dh)]; // best area fit
    case "bl":
      return [f.y + h, f.x]; // bottom-left
  }
}

function better(a: [number, number], b: [number, number]): boolean {
  return a[0] < b[0] - EPS || (Math.abs(a[0] - b[0]) < EPS && a[1] < b[1] - EPS);
}

// Best (free rectangle, orientation) for a job in one bin under the given rule. The "compact"
// rule scores by the resulting bounding box of the placed parts (area, then half-perimeter), so
// it keeps each sheet's stock rectangle as small as possible; the others score per free rect.
function findSpot(
  bin: Bin,
  opts: Sized[],
  h2: Heuristic,
): { x: number; y: number; o: Sized } | null {
  let best: { x: number; y: number; o: Sized; s: [number, number] } | null = null;
  for (const f of bin.free) {
    for (const o of opts) {
      let s: [number, number] | null;
      if (h2 === "compact") {
        if (o.w > f.w + EPS || o.h > f.h + EPS) {
          s = null;
        } else {
          const ex = Math.max(bin.extentX, f.x + o.aw);
          const ey = Math.max(bin.extentY, f.y + o.ah);
          s = [ex * ey, ex + ey];
        }
      } else {
        s = score(f, o.w, o.h, h2);
      }
      if (s && (!best || better(s, best.s))) best = { x: f.x, y: f.y, o, s };
    }
  }
  return best;
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS
  );
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x - EPS &&
    inner.y >= outer.y - EPS &&
    inner.x + inner.w <= outer.x + outer.w + EPS &&
    inner.y + inner.h <= outer.y + outer.h + EPS
  );
}

// Drop any free rectangle fully contained in another (keeps the list maximal & small).
function prune(free: Rect[]): void {
  for (let i = 0; i < free.length; i++) {
    for (let j = i + 1; j < free.length; j++) {
      if (contains(free[j]!, free[i]!)) {
        free.splice(i, 1);
        i--;
        break;
      }
      if (contains(free[i]!, free[j]!)) {
        free.splice(j, 1);
        j--;
      }
    }
  }
}

// Place an oriented part at (x,y): split every overlapped free rectangle into its maximal
// remaining sub-rectangles, prune, and record the translated placement.
function place(bin: Bin, x: number, y: number, o: Sized, margin: number): void {
  const r: Rect = { x, y, w: o.w, h: o.h };
  const next: Rect[] = [];
  for (const f of bin.free) {
    if (!overlaps(f, r)) {
      next.push(f);
      continue;
    }
    if (r.x > f.x + EPS) next.push({ x: f.x, y: f.y, w: r.x - f.x, h: f.h });
    if (r.x + r.w < f.x + f.w - EPS) {
      next.push({ x: r.x + r.w, y: f.y, w: f.x + f.w - (r.x + r.w), h: f.h });
    }
    if (r.y > f.y + EPS) next.push({ x: f.x, y: f.y, w: f.w, h: r.y - f.y });
    if (r.y + r.h < f.y + f.h - EPS) {
      next.push({ x: f.x, y: r.y + r.h, w: f.w, h: f.y + f.h - (r.y + r.h) });
    }
  }
  bin.free = next;
  prune(bin.free);
  bin.placements.push({ part: translatePart(o.part, margin + x, margin + y) });
  bin.usedW = Math.max(bin.usedW, margin + x + o.aw);
  bin.usedH = Math.max(bin.usedH, margin + y + o.ah);
  bin.extentX = Math.max(bin.extentX, x + o.aw);
  bin.extentY = Math.max(bin.extentY, y + o.ah);
}

// One full pack of all jobs: first-fit across bins (so earlier sheets fill first → fewer sheets),
// best position within a bin by the rule. Returns null if some job fits no empty bin (unreachable
// once unfittable parts are filtered out, but guards against it).
function packOnce(
  jobs: Job[],
  usableW: number,
  usableH: number,
  margin: number,
  h2: Heuristic,
): Bin[] | null {
  const bins: Bin[] = [];
  for (const job of jobs) {
    let placed = false;
    for (const bin of bins) {
      const spot = findSpot(bin, job.opts, h2);
      if (spot) {
        place(bin, spot.x, spot.y, spot.o, margin);
        placed = true;
        break;
      }
    }
    if (placed) continue;
    const bin: Bin = {
      free: [{ x: 0, y: 0, w: usableW, h: usableH }],
      placements: [],
      usedW: 0,
      usedH: 0,
      extentX: 0,
      extentY: 0,
    };
    const spot = findSpot(bin, job.opts, h2);
    if (!spot) return null;
    place(bin, spot.x, spot.y, spot.o, margin);
    bins.push(bin);
  }
  return bins;
}

// The stock rectangle actually cut for a sheet is the bounding box of its parts.
function stockArea(bin: Bin): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pl of bin.placements) {
    const b = bbox(pl.part);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return maxX > minX ? (maxX - minX) * (maxY - minY) : 0;
}

// Compare two complete layouts: fewer sheets wins; then the smaller TOTAL stock area (sum of the
// per-sheet bounding boxes), since each sheet is cut as its own rectangle from larger stock.
function layoutBetter(a: Bin[], b: Bin[]): boolean {
  if (a.length !== b.length) return a.length < b.length;
  const total = (bins: Bin[]) => bins.reduce((s, bn) => s + stockArea(bn), 0);
  return total(a) < total(b) - EPS;
}

function contourBox(c: Contour): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of c) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

// True-shape compaction. MaxRects packs by bounding box, so it leaves a full bbox+gap of air
// around every part even where their real outlines could interlock. This post-pass slides each
// part toward the sheet origin (down, then left) until its actual OUTLINE — not its box — meets a
// neighbour or the sheet border, keeping >= `gap` of clearance to whatever stops it. That lets
// concave features mesh (a side wall's feet drop into the base's finger gaps), shrinking the stock
// rectangle. Parts only ever move toward the origin, so the bounding box never grows and the sheet
// count is unchanged; the order is position-sorted, so it stays deterministic.
function compact(placements: Placement[], margin: number, gap: number): Placement[] {
  const n = placements.length;
  if (n < 2) return placements;
  // Independent copies of each outline in sheet coords, plus the cumulative shift applied to each.
  const outers = placements.map((p) => dedupe(p.part.outer).map((q) => ({ x: q.x, y: q.y })));
  const off = placements.map(() => ({ x: 0, y: 0 }));
  const dirs: [number, number][] = [
    [0, -1], // settle downward first
    [-1, 0], // then leftward
  ];
  for (let round = 0; round < 8; round++) {
    let moved = 0;
    for (const [dx, dy] of dirs) {
      const boxes = outers.map(contourBox);
      const order = [...outers.keys()].sort((a, b) =>
        dy === -1
          ? boxes[a]!.minY - boxes[b]!.minY || a - b
          : boxes[a]!.minX - boxes[b]!.minX || a - b,
      );
      for (const i of order) {
        const box = boxes[i]!;
        const cap = dx === -1 ? box.minX - margin : box.minY - margin; // distance to the border
        if (cap <= 1e-6) continue;
        let contact = Infinity;
        for (let k = 0; k < n; k++) {
          if (k === i) continue;
          const bk = boxes[k]!;
          // only neighbours overlapping the perpendicular span can block an axis-aligned slide
          const offPath =
            dy === -1
              ? bk.maxX <= box.minX || bk.minX >= box.maxX
              : bk.maxY <= box.minY || bk.minY >= box.maxY;
          if (offPath) continue;
          const d = slideDistance(outers[i]!, dx, dy, outers[k]!);
          if (d < contact) contact = d;
        }
        const travel = Math.min(cap, contact - gap); // keep `gap` of clearance to a neighbour
        if (travel <= 1e-6) continue;
        const sx = dx * travel;
        const sy = dy * travel;
        outers[i] = outers[i]!.map((q) => ({ x: q.x + sx, y: q.y + sy }));
        boxes[i] = contourBox(outers[i]!);
        off[i]!.x += sx;
        off[i]!.y += sy;
        moved += travel;
      }
    }
    if (moved < 1e-3) break;
  }
  return placements.map((p, i) => ({ part: translatePart(p.part, off[i]!.x, off[i]!.y) }));
}

export function pack(
  parts: Part[],
  bedW: number,
  bedH: number,
  margin: number,
  gap: number,
): PackResult {
  const warnings: string[] = [];
  const usableW = bedW - 2 * margin;
  const usableH = bedH - 2 * margin;

  const jobs: Job[] = [];
  for (const part of parts) {
    const opts = orientations(part, usableW, usableH, gap);
    if (opts.length === 0) {
      const s = size(normalize(part));
      warnings.push(
        `Part "${part.name}" is ${s.w.toFixed(1)}x${s.h.toFixed(1)}mm and does not fit the usable bed ` +
          `${usableW.toFixed(1)}x${usableH.toFixed(1)}mm (bed ${bedW}x${bedH}, margin ${margin}). ` +
          `Use the pass-through, the slats (vs honeycomb), or smaller parameters.`,
      );
      continue;
    }
    const o0 = opts[0]!;
    jobs.push({
      name: part.name,
      opts,
      area: o0.aw * o0.ah,
      maxSide: Math.max(o0.aw, o0.ah),
      w0: o0.aw,
      h0: o0.ah,
    });
  }

  // Several decreasing sort orders; big/awkward parts placed first pack the tightest.
  const sorts: ((a: Job, b: Job) => number)[] = [
    (a, b) => b.area - a.area,
    (a, b) => b.maxSide - a.maxSide || b.area - a.area,
    (a, b) => b.h0 - a.h0 || b.w0 - a.w0,
    (a, b) => b.w0 - a.w0 || b.h0 - a.h0,
  ];

  // Try every (sort order × placement rule) and keep the best layout.
  let best: Bin[] | null = null;
  for (const cmp of sorts) {
    const ordered = [...jobs].sort(cmp);
    for (const h2 of HEURISTICS) {
      const bins = packOnce(ordered, usableW, usableH, margin, h2);
      if (bins && (!best || layoutBetter(bins, best))) best = bins;
    }
  }

  if (!best) {
    for (const job of jobs)
      warnings.push(`Part "${job.name}" could not be placed on an empty sheet.`);
    return { sheets: [], warnings };
  }

  const sheets = best.map((b) => {
    const placements = compact(b.placements, margin, gap);
    let usedW = 0;
    let usedH = 0;
    for (const pl of placements) {
      const bb = bbox(pl.part);
      if (bb.maxX > usedW) usedW = bb.maxX;
      if (bb.maxY > usedH) usedH = bb.maxY;
    }
    return { placements, usedW, usedH };
  });
  return { sheets, warnings };
}
