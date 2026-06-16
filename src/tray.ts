// Builds the six panels of one stackable A4 tray as y-up Parts (nominal geometry, no kerf).
// (base, two sides, back, and two front halves split by the grab channel.)
//
// Conventions (assembled box):
//   X = left-right (interior width iw), Y = front-back (interior depth id), Z = up.
//   Floor reference y=0 is the bottom edge of the walls; the base sits flush at the bottom,
//   occupying z in [0, t]. Usable paper depth is above it.
//   Side walls carry the stacking feet (below y=0) and sockets (notched into the top).
//
// ALL joints are finger (box) joints:
//   - corners: side<->front and side<->back interlock along the vertical edges.
//   - bottom: the base interlocks with the bottom edge of every wall. The wall bottom edge
//     is notched up by t where a base finger fills it, and solid down to y=0 elsewhere.
//     Two stretches of the side-wall bottom (2-3 fingers each) extend down to -footHeight as
//     rounded feet; the base omits its fingers there. Feet/sockets share one rounded profile.
//
// Joint phase rule (so the two side panels are identical and the two ends of front/back
// match): side walls are "tab-first" (startTab=true) on their vertical end edges;
// front/back walls are "gap-first" (startTab=false). Base edges are gap-first so the
// corners stay solid wall.

import { type Params, type Derived, derive } from "./params.ts";
import { dedupe, fillet, roundCorners, type Part, type Pt } from "./geometry.ts";

const pt = (x: number, y: number): Pt => ({ x, y });

const ARC_SEGS = 8; // straight segments per rounded corner
const TOOL_R = 6; // mm: smallest radius a sanding sponge/dowel can reach into a concave corner

export type FingerSpec = { count: number; seg: number; len: number };

// Odd finger count (>= 3) => symmetric pattern with matching ends and a real joint even on
// short edges.
export function fingerSpec(len: number, targetW: number): FingerSpec {
  let count = Math.max(3, Math.round(len / targetW));
  if (count % 2 === 0) count += 1;
  return { count, seg: len / count, len };
}

// Staircase polyline for a finger-jointed edge from p0 to p1. Tabs protrude by `depth`
// along (outx,outy). Returned points are ordered p0 -> p1 (caller may reverse).
function fingerPolyline(
  p0: Pt,
  p1: Pt,
  outx: number,
  outy: number,
  depth: number,
  spec: FingerSpec,
  startTab: boolean,
  skip?: Set<number>,
): Pt[] {
  const { count, seg } = spec;
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const L = Math.hypot(dx, dy);
  const ax = dx / L;
  const ay = dy / L;
  // skipped segments stay flush (no tab) — used where a foot replaces the base joint.
  const lvl = (k: number) => (skip?.has(k) ? 0 : (k % 2 === 0) === startTab ? depth : 0);
  const P = (s: number, out: number): Pt => ({
    x: p0.x + ax * s + outx * out,
    y: p0.y + ay * s + outy * out,
  });
  const pts: Pt[] = [P(0, lvl(0))];
  for (let k = 1; k < count; k++) {
    pts.push(P(k * seg, lvl(k - 1)));
    pts.push(P(k * seg, lvl(k)));
  }
  pts.push(P(L, lvl(count - 1)));
  return pts;
}

// Notch-only bottom edge of a wall, from (0,0) to (spec.len,0). Odd-index segments are notched
// UP by `t` (+slotFit clearance) to receive a base finger; even segments stay solid at y=0.
// Used by walls without feet (the back). Feet live in sideBottomEdge().
function bottomEdge(spec: FingerSpec, t: number, slotFit: number): Pt[] {
  const e = slotFit / 2;
  const pts: Pt[] = [pt(0, 0)];
  for (let k = 0; k < spec.count; k++) {
    if (k % 2 === 1) {
      const a = k * spec.seg;
      const b = (k + 1) * spec.seg;
      pts.push(pt(a - e, 0), pt(a - e, t + e), pt(b + e, t + e), pt(b + e, 0));
    }
  }
  pts.push(pt(spec.len, 0));
  return pts;
}

// A rounded trapezoid notch/foot from (a,y0) to (b,y0), dipping `depth` in the `sgn` (+/-1) y
// direction, tapered inward by `inset` at the deep end, with the two deep corners rounded by `r`.
// Shared single source of truth for the stacking feet (sgn -1 from y=0) and their matching
// sockets (sgn -1 from the wall top), so a foot always seats in a socket. Returned left->right.
function footProfile(
  a: number,
  b: number,
  y0: number,
  depth: number,
  sgn: number,
  inset: number,
  r: number,
): Pt[] {
  const yDeep = y0 + sgn * depth;
  const ml = pt(a, y0);
  const bl = pt(a + inset, yDeep);
  const br = pt(b - inset, yDeep);
  const mr = pt(b, y0);
  return [ml, ...fillet(ml, bl, br, r, ARC_SEGS), ...fillet(bl, br, mr, r, ARC_SEGS), mr];
}

// Bottom edge of a side wall: notches on odd segments (base fingers), with rounded multi-segment
// feet over the given segment ranges. Inside a foot the wall extends DOWN by `fh` instead of
// notching, so the base must omit its fingers there (handled by the caller's skip set).
function sideBottomEdge(
  spec: FingerSpec,
  t: number,
  slotFit: number,
  footSegRanges: [number, number][],
  fh: number,
  inset: number,
  r: number,
): Pt[] {
  const e = slotFit / 2;
  const { seg, count, len } = spec;
  const pts: Pt[] = [pt(0, 0)];
  let k = 0;
  while (k < count) {
    const fr = footSegRanges.find(([s]) => s === k);
    if (fr) {
      pts.push(...footProfile(fr[0] * seg, fr[1] * seg, 0, fh, -1, inset, r));
      k = fr[1];
      continue;
    }
    if (k % 2 === 1) {
      const a = k * seg;
      const b = (k + 1) * seg;
      pts.push(pt(a - e, 0), pt(a - e, t + e), pt(b + e, t + e), pt(b + e, 0));
    }
    k++;
  }
  pts.push(pt(len, 0));
  return pts;
}

// Bottom edge of a wall over the segment sub-range [kStart, kEnd), from (kStart*seg, 0) to
// (kEnd*seg, 0). Odd-index segments notch UP by t (+slotFit) to receive a base finger, exactly
// as bottomEdge() does over the whole edge — so a partial wall (a split front half) still mates
// with the same base tabs. The notch nearest the grab channel (`skipNotchAt`) is forced solid so
// the channel wall meets solid material (no slant cutting into an open notch); notches are
// clamped to the sub-range so they never poke past the channel edge. No feet here.
function bottomEdgeRange(
  seg: number,
  kStart: number,
  kEnd: number,
  t: number,
  slotFit: number,
  skipNotchAt: number,
): Pt[] {
  const e = slotFit / 2;
  const lo = kStart * seg;
  const hi = kEnd * seg;
  const pts: Pt[] = [pt(lo, 0)];
  for (let k = kStart; k < kEnd; k++) {
    if (k % 2 === 1 && k !== skipNotchAt) {
      const a = Math.max(k * seg - e, lo);
      const b = Math.min((k + 1) * seg + e, hi);
      pts.push(pt(a, 0), pt(a, t + e), pt(b, t + e), pt(b, 0));
    }
  }
  pts.push(pt(hi, 0));
  return pts;
}

// The centred grab channel, expressed in base-finger-segment columns of `spec` (so the channel
// edges land on finger boundaries and every joint still mates). The channel keeps segments
// [0,kL) on the left and [kR,count) on the right; segments [kL,kR) are the opening. kR is the
// segment boundary nearest the requested half-width; kL is its mirror so the opening is centred.
function grabColumns(iw: number, spec: FingerSpec, scoopBotW: number): { kL: number; kR: number } {
  const { count, seg } = spec;
  let kR = Math.round((iw / 2 + scoopBotW / 2) / seg);
  const kMin = Math.floor(count / 2) + 1; // smallest kR that leaves a non-empty opening
  const kMax = count - 2; // keep >= 2 finger segments on each side of the opening
  if (kR < kMin) kR = kMin;
  if (kR > kMax) kR = kMax;
  return { kL: count - kR, kR };
}

// Count odd integers in [lo, hi) — i.e. the number of finger notches in a wall sub-range.
function oddCount(lo: number, hi: number): number {
  return Math.floor(hi / 2) - Math.floor(lo / 2);
}

// Two feet per side wall, each spanning `span` finger segments (3 when there's room, else 2) so
// the feet are substantial rather than a single thin tab. Returned as segment-index ranges
// [start, end), a couple of segments in from each corner and mirror-symmetric.
function footRangesFor(spec: FingerSpec): [number, number][] {
  const n = spec.count;
  const span = n >= 13 ? 3 : 2;
  const margin = 2; // finger segments kept clear at each corner
  const sL = margin;
  const eL = margin + span;
  const eR = n - margin;
  const sR = eR - span;
  if (eL < sR)
    return [
      [sL, eL],
      [sR, eR],
    ];
  return [[sL, Math.min(eL, n - 1)]]; // tiny tray: a single foot
}

export type TrayParts = {
  base: Part;
  side: Part; // used twice (identical left & right)
  back: Part;
  frontL: Part; // front splits into two halves around the full-height grab channel
  frontR: Part;
};

// Counts surfaced for sanity asserts in generate.ts.
export type TrayMeta = {
  cornerW: FingerSpec; // side<->back joint (full height)
  cornerF: FingerSpec; // side<->front joint (front height)
  baseLongFingers: number; // base fingers along id  == notches per side wall
  baseBackFingers: number; // base fingers along the back edge (full iw) == back-wall notches
  baseFrontFingers: number; // base fingers along the front edge (iw minus the grab opening)
  sideNotches: number;
  backNotches: number;
  frontNotchesL: number; // notches on the left front half  (mate base front tabs left of opening)
  frontNotchesR: number; // notches on the right front half (mate base front tabs right of opening)
  feetPerSide: number;
  socketsPerSide: number;
  footWidth: number; // mm, mouth width of each foot
  footRanges: [number, number][];
  socketRanges: [number, number][];
  grab: { bottomW: number; topW: number; depth: number }; // the grab channel / floor scoop
};

export function validateParams(p: Params, d: Derived): void {
  const t = p.thickness;
  const specID = fingerSpec(d.id, p.baseTabWidth);
  const specIW = fingerSpec(d.iw, p.baseTabWidth);
  const { kL, kR } = grabColumns(d.iw, specIW, p.scoopBotW);
  const checks: [boolean, string][] = [
    [p.frontHeight > t + 2, `frontHeight (${p.frontHeight}) must exceed thickness+2 (${t + 2})`],
    [
      p.frontHeight < d.wallHeight,
      `frontHeight (${p.frontHeight}) must be below wallHeight (${d.wallHeight})`,
    ],
    [
      p.footHeight < d.wallHeight,
      `footHeight (${p.footHeight}) must be < wallHeight (${d.wallHeight})`,
    ],
    [p.scoopTopW < d.iw, `scoopTopW (${p.scoopTopW}) must be < interior width iw (${d.iw})`],
    [
      p.scoopBotW <= p.scoopTopW,
      `scoopBotW (${p.scoopBotW}) must be <= scoopTopW (${p.scoopTopW})`,
    ],
    [
      footRangesFor(specID).length === 2,
      `baseTabWidth (${p.baseTabWidth}) too large: need enough base fingers along id (got ${specID.count}) for two feet; lower it`,
    ],
    [
      specIW.count >= 5 && kR > kL,
      `baseTabWidth (${p.baseTabWidth}) too large: need >= 5 base fingers along iw for the grab channel (got ${specIW.count}); lower it`,
    ],
    [
      p.grabDepth > t && p.grabDepth < d.id - 2 * t,
      `grabDepth (${p.grabDepth}) must be between thickness (${t}) and id-2*thickness (${d.id - 2 * t})`,
    ],
    [
      p.tabProud >= 0 && p.tabProud <= t,
      `tabProud (${p.tabProud}) must be between 0 and thickness (${t})`,
    ],
    [p.edgeRadius >= 0, `edgeRadius (${p.edgeRadius}) must be >= 0`],
  ];
  for (const [ok, msg] of checks) if (!ok) throw new Error(`Invalid parameters: ${msg}`);
}

export function buildTray(p: Params): { parts: TrayParts; meta: TrayMeta } {
  const d = derive(p);
  validateParams(p, d);

  const t = p.thickness;
  const sf = p.slotFit;
  const { iw, id, wallHeight } = d;
  const fh = p.footHeight;
  // Finger/tab protrusion length. Flush joints reach exactly the mating panel's face (= t); with
  // tabProud the teeth run past it so the nubs can be sanded flush after assembly. Corner joints
  // are perpendicular interlocks, so lengthening both mating combs only adds the proud overhang —
  // seating is set by the gap floors, which don't move. Wall notches that RECEIVE base tabs stay
  // at t (they only need to clear the base thickness); only the protruding members use tp.
  const tp = t + p.tabProud;
  // Edge rounding for sandability. >0 turns on "sanding mode": the exposed convex corners that
  // frame the open front get a fillet of `er`, and the concave corners (grab scoop, sockets) are
  // floored to a sanding-tool radius (`cFloor`) so a sponge can reach in. The rim corners that sit
  // atop the full-height finger joints are left sharp on purpose — rounding them would deform the
  // mating gaps. er=0 leaves every corner sharp, byte-identical to the un-rounded output.
  const er = p.edgeRadius;
  const cFloor = er > 0 ? TOOL_R : 0;

  const cornerW = fingerSpec(wallHeight, p.fingerWidth);
  const cornerF = fingerSpec(p.frontHeight, p.fingerWidth);
  const specID = fingerSpec(id, p.baseTabWidth); // base long edges <-> side bottoms
  const specIW = fingerSpec(iw, p.baseTabWidth); // base short edges <-> front/back bottoms

  const shortFingers = Math.floor(specIW.count / 2);

  // Feet/sockets: two feet per side wall, each spanning 2-3 finger segments. The base must omit
  // its long-edge fingers under the feet (the wall has no notch there), so collect those segment
  // indices to skip. Feet are mirror-symmetric, so the skip set is the same on both long edges.
  const footSegRanges = footRangesFor(specID);
  const footRanges: [number, number][] = footSegRanges.map(([s, e]) => [
    s * specID.seg,
    e * specID.seg,
  ]);
  const socketRanges = footRanges; // same x so a stacked tray seats
  const skipLong = new Set<number>();
  for (const [s, e] of footSegRanges) for (let k = s; k < e; k++) if (k % 2 === 1) skipLong.add(k);
  // Base long-edge fingers that still mate (== side-wall notches): all odd segments minus feet.
  const longFingers = Math.floor(specID.count / 2) - skipLong.size;

  // Rounded foot/socket profile: a gentle inward taper plus rounded deep corners, echoing the
  // rounded grab scoop. The matching socket reuses footProfile so feet always seat.
  const footInset = Math.min(fh * 0.4, specID.seg * 0.35);
  const rFoot = Math.max(Math.min(fh * 0.5, specID.seg * 0.35), cFloor);

  // Grab channel: a centred, full-height opening that splits the front wall, with a matching
  // scoop cut back into the base floor — so a stack of paper is easy to lift from the front.
  // The channel edges snap to base-finger columns [kL, kR) so every remaining joint still mates.
  const cx = iw / 2;
  const { kL, kR } = grabColumns(iw, specIW, p.scoopBotW);
  const xL = kL * specIW.seg; // left edge of the opening at the floor line
  const xR = kR * specIW.seg; // right edge of the opening at the floor line
  const grab = p.grabDepth;
  // Scoop corner radii (matching the rounded feet): a generous round at the front-wall mouth,
  // smaller rounds where the channel/floor scoop meet the floor line and the scoop's back edge.
  const rMouth = Math.max(Math.min(p.frontHeight * 0.45, (xR - xL) * 0.3, 10), cFloor);
  const rFloor = Math.max(Math.min(grab * 0.3, (xR - xL) * 0.25, 5), cFloor);
  const rBack = Math.max(Math.min(grab * 0.4, (xR - xL) * 0.3, 12), cFloor);

  // ---- BASE: iw x id, finger tabs (depth t, gap-first) on all four edges, with a centred
  //      scoop cut back into the front edge over [xL, xR] to grabDepth ----
  const base: Part = (() => {
    const o: Pt[] = [];
    // front edge (-y) with the grab scoop: tabs up to xL, recess back by grab, tabs from xR on.
    // Odd segments protrude as tabs, except the two channel-adjacent fingers (kL-1, kR) which are
    // forced flush so the scoop walls meet solid wall (matching the forced-solid front halves).
    const isTab = (k: number): boolean => k % 2 === 1 && k !== kL - 1 && k !== kR;
    const lvl = (k: number): number => (isTab(k) ? -tp : 0);
    o.push(pt(0, lvl(0)));
    for (let k = 1; k < kL; k++) {
      o.push(pt(k * specIW.seg, lvl(k - 1)), pt(k * specIW.seg, lvl(k)));
    }
    o.push(pt(xL, lvl(kL - 1)), pt(xL, grab), pt(xR, grab), pt(xR, lvl(kR)));
    for (let k = kR + 1; k < specIW.count; k++) {
      o.push(pt(k * specIW.seg, lvl(k - 1)), pt(k * specIW.seg, lvl(k)));
    }
    o.push(pt(iw, lvl(specIW.count - 1)));
    o.push(...fingerPolyline(pt(iw, 0), pt(iw, id), +1, 0, tp, specID, false, skipLong)); // right
    o.push(...fingerPolyline(pt(iw, id), pt(0, id), 0, +1, tp, specIW, false)); // back (+y)
    o.push(...fingerPolyline(pt(0, id), pt(0, 0), -1, 0, tp, specID, false, skipLong)); // left
    // round the floor-scoop corners (back + where it meets the front edge)
    const ring = roundCorners(
      dedupe(o),
      [
        { p: pt(xL, grab), r: rBack },
        { p: pt(xR, grab), r: rBack },
        { p: pt(xL, 0), r: rFloor },
        { p: pt(xR, 0), r: rFloor },
      ],
      ARC_SEGS,
    );
    return { name: "base", outer: ring, holes: [] };
  })();

  // ---- SIDE: id x wallHeight; rounded multi-tab feet on the bottom, matching sockets on top ----
  const side: Part = (() => {
    const o: Pt[] = [];
    o.push(...sideBottomEdge(specID, t, sf, footSegRanges, fh, footInset, rFoot)); // notches + feet
    o.push(...fingerPolyline(pt(id, 0), pt(id, wallHeight), +1, 0, tp, cornerW, true)); // back edge
    // top edge back -> front with sockets (rounded, matching the feet + slotFit clearance)
    o.push(pt(id, wallHeight));
    for (const [a, b] of [...socketRanges].reverse()) {
      const socket = footProfile(
        a - sf / 2,
        b + sf / 2,
        wallHeight,
        fh + sf / 2,
        -1,
        footInset,
        rFoot,
      );
      o.push(...socket.reverse()); // emit right -> left to match the top-edge traversal
    }
    o.push(pt(0, wallHeight));
    // front edge: plain down to frontHeight, then fingers (out -x) down to 0
    o.push(pt(0, p.frontHeight));
    const frontFingers = fingerPolyline(pt(0, 0), pt(0, p.frontHeight), -1, 0, tp, cornerF, true);
    frontFingers.reverse();
    o.push(...frontFingers);
    // soften the exposed front-top corner (the side rises above the low front wall here, so this
    // corner is free of any joint) when sanding-mode is on; otherwise leave the ring untouched.
    const outer = er > 0 ? roundCorners(dedupe(o), [{ p: pt(0, wallHeight), r: er }], ARC_SEGS) : o;
    return { name: "side", outer, holes: [] };
  })();

  // ---- BACK: iw x wallHeight; finger-jointed bottom + corner fingers L/R ----
  const back: Part = (() => {
    const o: Pt[] = [];
    o.push(...bottomEdge(specIW, t, sf)); // bottom notches
    o.push(...fingerPolyline(pt(iw, 0), pt(iw, wallHeight), +1, 0, tp, cornerW, false)); // right
    o.push(pt(iw, wallHeight), pt(0, wallHeight)); // top plain
    const leftFingers = fingerPolyline(pt(0, 0), pt(0, wallHeight), -1, 0, tp, cornerW, false);
    leftFingers.reverse();
    o.push(...leftFingers); // left
    return { name: "back", outer: o, holes: [] };
  })();

  // ---- FRONT: split into two halves by the full-height grab channel. Each half is finger-
  //      jointed to the base (outside the opening) and to its side wall (the corner). The inner
  //      edge is the trapezoid channel wall, slanting from scoopTopW at the top to xL/xR at the
  //      floor (the opening narrows toward the bottom, matching the floor scoop width). ----
  const yTop = p.frontHeight;
  const xTopL = cx - p.scoopTopW / 2;
  const xTopR = cx + p.scoopTopW / 2;

  // right half: floor line xR..iw, up the right corner, across the top, down the channel slant.
  // Segment kR (channel-adjacent) is forced solid so the slant lands on solid wall at the floor.
  const frontR: Part = (() => {
    const o: Pt[] = [];
    o.push(...bottomEdgeRange(specIW.seg, kR, specIW.count, t, sf, kR)); // bottom (xR -> iw)
    o.push(...fingerPolyline(pt(iw, 0), pt(iw, yTop), +1, 0, tp, cornerF, false)); // right corner
    o.push(pt(iw, yTop), pt(xTopR, yTop)); // top edge to channel
    o.push(pt(xR, 0)); // channel wall slant down to the floor
    const ring = roundCorners(
      dedupe(o),
      [
        { p: pt(xTopR, yTop), r: rMouth },
        { p: pt(xR, 0), r: rFloor },
        { p: pt(iw, yTop), r: er }, // exposed top-outer corner of the front (no-op when er=0)
      ],
      ARC_SEGS,
    );
    return { name: "front-R", outer: ring, holes: [] };
  })();

  // left half: floor line 0..xL, up the channel slant, across the top, down the left corner.
  // Segment kL-1 (channel-adjacent) is forced solid for the same reason.
  const frontL: Part = (() => {
    const o: Pt[] = [];
    o.push(...bottomEdgeRange(specIW.seg, 0, kL, t, sf, kL - 1)); // bottom (0 -> xL)
    o.push(pt(xTopL, yTop)); // channel wall slant up to the top
    o.push(pt(0, yTop)); // top edge to the left corner
    const leftFingers = fingerPolyline(pt(0, 0), pt(0, yTop), -1, 0, tp, cornerF, false);
    leftFingers.reverse();
    o.push(...leftFingers); // left corner down to the floor
    const ring = roundCorners(
      dedupe(o),
      [
        { p: pt(xTopL, yTop), r: rMouth },
        { p: pt(xL, 0), r: rFloor },
        { p: pt(0, yTop), r: er }, // exposed top-outer corner of the front (no-op when er=0)
      ],
      ARC_SEGS,
    );
    return { name: "front-L", outer: ring, holes: [] };
  })();

  // Notch counts exclude the channel-adjacent finger we forced solid (when it was an odd segment).
  const frontNotchesL = oddCount(0, kL) - ((kL - 1) % 2 === 1 ? 1 : 0);
  const frontNotchesR = oddCount(kR, specIW.count) - (kR % 2 === 1 ? 1 : 0);

  const meta: TrayMeta = {
    cornerW,
    cornerF,
    baseLongFingers: longFingers,
    baseBackFingers: shortFingers,
    baseFrontFingers: frontNotchesL + frontNotchesR,
    sideNotches: longFingers,
    backNotches: shortFingers,
    frontNotchesL,
    frontNotchesR,
    feetPerSide: footRanges.length,
    socketsPerSide: socketRanges.length,
    footWidth: footRanges[0] ? footRanges[0][1] - footRanges[0][0] : 0,
    footRanges,
    socketRanges,
    grab: { bottomW: xR - xL, topW: p.scoopTopW, depth: grab },
  };

  return { parts: { base, side, back, frontL, frontR }, meta };
}
