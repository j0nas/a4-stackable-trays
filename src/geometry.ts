// Minimal 2D geometry: points, closed contours, parts, kerf offsetting, transforms.
// Coordinate convention here is y-UP (y increases upward) throughout the build.
// The y-flip to screen/output coordinates happens once, identically, in the writers.

export type Pt = { x: number; y: number };

// A Contour is an ordered list of vertices; the closing edge (last -> first) is implicit.
export type Contour = Pt[];

export type Part = {
  name: string;
  outer: Contour; // wound CCW
  holes: Contour[]; // each wound CW
};

const EPS = 1e-9;

export function signedArea(c: Contour): number {
  let a = 0;
  for (let i = 0; i < c.length; i++) {
    const p = c[i]!;
    const q = c[(i + 1) % c.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2; // > 0 => CCW (in y-up coords)
}

export function ensureWinding(c: Contour, ccw: boolean): Contour {
  const isCcw = signedArea(c) > 0;
  return isCcw === ccw ? c : [...c].reverse();
}

// Remove consecutive duplicate points (within epsilon) so edges have non-zero length.
export function dedupe(c: Contour): Contour {
  const out: Pt[] = [];
  for (const p of c) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-7) out.push(p);
  }
  // also drop a trailing point equal to the first
  if (out.length > 1) {
    const a = out[0]!;
    const b = out[out.length - 1]!;
    if (Math.hypot(a.x - b.x, a.y - b.y) <= 1e-7) out.pop();
  }
  return out;
}

// Right-hand normal of a directed edge p->q (edge dir rotated -90deg), unit length.
function rightNormal(p: Pt, q: Pt): Pt {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dy / len, y: -dx / len };
}

// Intersection of two infinite lines, each given as point + direction.
function lineIntersect(p1: Pt, d1: Pt, p2: Pt, d2: Pt): Pt | null {
  const denom = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(denom) < EPS) return null; // parallel
  const t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / denom;
  return { x: p1.x + t * d1.x, y: p1.y + t * d1.y };
}

// Offset a closed contour by distance d along each edge's right-hand normal.
// For a CCW contour the right normal points outward (=> expand);
// for a CW contour it points into the hole (=> shrink). Pass d = kerf/2.
export function offsetContour(contourIn: Contour, d: number): Contour {
  const contour = dedupe(contourIn);
  const n = contour.length;
  if (n < 3 || Math.abs(d) < 1e-12) return contour;

  // Pre-compute, per edge i (contour[i] -> contour[i+1]): a point on the offset line
  // and the edge direction.
  const offPoint: Pt[] = [];
  const dir: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = contour[i]!;
    const b = contour[(i + 1) % n]!;
    const nrm = rightNormal(a, b);
    offPoint.push({ x: a.x + nrm.x * d, y: a.y + nrm.y * d });
    dir.push({ x: b.x - a.x, y: b.y - a.y });
  }

  // Each vertex j is the intersection of offset-edge (j-1) and offset-edge j.
  const out: Pt[] = [];
  for (let j = 0; j < n; j++) {
    const i0 = (j - 1 + n) % n;
    const i1 = j;
    const hit = lineIntersect(offPoint[i0]!, dir[i0]!, offPoint[i1]!, dir[i1]!);
    if (hit) {
      out.push(hit);
    } else {
      // Collinear/parallel consecutive edges: just push the vertex moved by edge i1's normal.
      const nrm = rightNormal(contour[i1]!, contour[(i1 + 1) % n]!);
      out.push({ x: contour[j]!.x + nrm.x * d, y: contour[j]!.y + nrm.y * d });
    }
  }
  return out;
}

export function offsetPart(part: Part, d: number): Part {
  return {
    name: part.name,
    outer: offsetContour(ensureWinding(part.outer, true), d),
    holes: part.holes.map((h) => offsetContour(ensureWinding(h, false), d)),
  };
}

// ---- rounded corners ----

// Round the corner at B (between neighbours A and C) with a tangent circular fillet of radius
// r, tessellated into `segs` straight segments. Returns the arc points from the tangent on the
// A-B edge to the tangent on the B-C edge (so it replaces B). Falls back to [B] when the corner
// is straight/degenerate. The fillet distance is clamped to the shorter neighbouring edge, so an
// over-large radius simply rounds as much as fits rather than blowing up.
export function fillet(A: Pt, B: Pt, C: Pt, r: number, segs: number): Pt[] {
  if (r <= 0 || segs < 1) return [B];
  const u1x = A.x - B.x;
  const u1y = A.y - B.y;
  const u2x = C.x - B.x;
  const u2y = C.y - B.y;
  const l1 = Math.hypot(u1x, u1y);
  const l2 = Math.hypot(u2x, u2y);
  if (l1 < 1e-9 || l2 < 1e-9) return [B];
  const n1x = u1x / l1;
  const n1y = u1y / l1;
  const n2x = u2x / l2;
  const n2y = u2y / l2;
  let cosA = n1x * n2x + n1y * n2y;
  cosA = Math.max(-1, Math.min(1, cosA));
  const half = Math.acos(cosA) / 2;
  if (half < 1e-4 || half > Math.PI / 2 - 1e-4) return [B]; // straight or spike
  const tanHalf = Math.tan(half);
  let d = r / tanHalf; // distance from B to each tangent point
  const maxd = Math.min(l1, l2) * 0.5;
  if (d > maxd) d = maxd;
  const rEff = d * tanHalf;
  const T1 = { x: B.x + n1x * d, y: B.y + n1y * d };
  const bisx = n1x + n2x;
  const bisy = n1y + n2y;
  const bl = Math.hypot(bisx, bisy);
  if (bl < 1e-9) return [B];
  const cdist = rEff / Math.sin(half);
  const center = { x: B.x + (bisx / bl) * cdist, y: B.y + (bisy / bl) * cdist };
  const T2 = { x: B.x + n2x * d, y: B.y + n2y * d };
  let a0 = Math.atan2(T1.y - center.y, T1.x - center.x);
  const a1 = Math.atan2(T2.y - center.y, T2.x - center.x);
  let da = a1 - a0;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  const out: Pt[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = a0 + da * (i / segs);
    out.push({ x: center.x + rEff * Math.cos(a), y: center.y + rEff * Math.sin(a) });
  }
  return out;
}

// Round selected corners of a closed ring. `corners` lists the vertex coordinates to round and
// the radius for each; vertices are matched by position (within epsilon), so callers build the
// sharp ring first and then name the corners to soften — order-independent and robust to inserts.
export function roundCorners(
  ring: Contour,
  corners: { p: Pt; r: number }[],
  segs: number,
): Contour {
  const n = ring.length;
  if (n < 3) return ring;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const B = ring[i]!;
    const m = corners.find((c) => Math.hypot(c.p.x - B.x, c.p.y - B.y) < 1e-6);
    if (m) out.push(...fillet(ring[(i - 1 + n) % n]!, B, ring[(i + 1) % n]!, m.r, segs));
    else out.push(B);
  }
  return out;
}

// ---- transforms ----

function mapPart(part: Part, f: (p: Pt) => Pt): Part {
  return {
    name: part.name,
    outer: part.outer.map(f),
    holes: part.holes.map((h) => h.map(f)),
  };
}

export function translatePart(part: Part, dx: number, dy: number): Part {
  return mapPart(part, (p) => ({ x: p.x + dx, y: p.y + dy }));
}

// Rotate 90deg CCW about the origin: (x,y) -> (-y, x).
export function rotate90Part(part: Part): Part {
  return mapPart(part, (p) => ({ x: -p.y, y: p.x }));
}

export function bbox(part: Part): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const all = [part.outer, ...part.holes];
  for (const c of all) {
    for (const p of c) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  return { minX, minY, maxX, maxY };
}

export function size(part: Part): { w: number; h: number } {
  const b = bbox(part);
  return { w: b.maxX - b.minX, h: b.maxY - b.minY };
}

// Move a part so its bounding box min corner sits at (0,0).
export function normalize(part: Part): Part {
  const b = bbox(part);
  return translatePart(part, -b.minX, -b.minY);
}

// ---- collision / true-shape compaction support ----

// Max distance `mover` can translate along the unit direction (dx,dy) before its boundary first
// touches `blocker`'s boundary, given the two are disjoint to start. Returns Infinity if they
// never meet along that ray. Exact for arbitrary (incl. concave) polygons: the first contact from
// a disjoint start is always a vertex-edge incidence, so the answer is the smallest positive
// translation over all (mover-vertex vs blocker-edge) and (blocker-vertex vs mover-edge) pairs.
// (The edge normal used is the unnormalised (ey,-ex); only signs/ratios matter, so it's exact.)
export function slideDistance(mover: Contour, dx: number, dy: number, blocker: Contour): number {
  let best = Infinity;
  const mn = mover.length;
  const bn = blocker.length;
  // mover vertex P advances onto a blocker edge Q->R
  for (let i = 0; i < mn; i++) {
    const P = mover[i]!;
    for (let j = 0; j < bn; j++) {
      const Q = blocker[j]!;
      const R = blocker[(j + 1) % bn]!;
      const ex = R.x - Q.x;
      const ey = R.y - Q.y;
      const ndotd = ey * dx - ex * dy;
      if (Math.abs(ndotd) < EPS) continue;
      const s = -(ey * (P.x - Q.x) - ex * (P.y - Q.y)) / ndotd;
      if (s < 1e-9 || s >= best) continue;
      const cx = P.x + s * dx - Q.x;
      const cy = P.y + s * dy - Q.y;
      const u = (cx * ex + cy * ey) / (ex * ex + ey * ey);
      if (u < -1e-9 || u > 1 + 1e-9) continue;
      best = s;
    }
  }
  // mover edge Q->R sweeps onto a (static) blocker vertex P
  for (let j = 0; j < bn; j++) {
    const P = blocker[j]!;
    for (let i = 0; i < mn; i++) {
      const Q = mover[i]!;
      const R = mover[(i + 1) % mn]!;
      const ex = R.x - Q.x;
      const ey = R.y - Q.y;
      const ndotd = ey * dx - ex * dy;
      if (Math.abs(ndotd) < EPS) continue;
      const s = (ey * (P.x - Q.x) - ex * (P.y - Q.y)) / ndotd;
      if (s < 1e-9 || s >= best) continue;
      const cx = P.x - s * dx - Q.x;
      const cy = P.y - s * dy - Q.y;
      const u = (cx * ex + cy * ey) / (ex * ex + ey * ey);
      if (u < -1e-9 || u > 1 + 1e-9) continue;
      best = s;
    }
  }
  return best;
}

function cross3(a: Pt, b: Pt, c: Pt): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function pointInContour(p: Pt, c: Contour): boolean {
  let inside = false;
  for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
    const a = c[i]!;
    const b = c[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

// True if two closed polygons share interior area. A proper edge crossing, or one polygon
// containing the other, counts as overlap; polygons that merely touch or sit a clearance apart
// do not. Used as the post-compaction overlap check (replaces a bbox-only test, which would flag
// validly interlocked parts as colliding).
export function contoursIntersect(a: Contour, b: Contour): boolean {
  const an = a.length;
  const bn = b.length;
  for (let i = 0; i < an; i++) {
    const p1 = a[i]!;
    const p2 = a[(i + 1) % an]!;
    for (let j = 0; j < bn; j++) {
      const p3 = b[j]!;
      const p4 = b[(j + 1) % bn]!;
      const d1 = cross3(p3, p4, p1);
      const d2 = cross3(p3, p4, p2);
      const d3 = cross3(p1, p2, p3);
      const d4 = cross3(p1, p2, p4);
      if (
        ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) &&
        ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))
      ) {
        return true;
      }
    }
  }
  return pointInContour(a[0]!, b) || pointInContour(b[0]!, a);
}
