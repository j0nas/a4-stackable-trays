// Where each flat panel sits in the assembled tray. This is the SINGLE source of truth for
// 3D placement, shared by the SVG isometric preview and the Three.js viewer so they can never
// drift. Pure/browser-safe; derives entirely from Params + buildTray output — no new params.

import type { Params, Derived } from "./params.ts";
import type { Part } from "./geometry.ts";
import type { TrayParts } from "./tray.ts";

export type V3 = { x: number; y: number; z: number };

// A panel placed in 3D. A panel-local point (x,y) maps to world o + x*u + y*v; the solid is
// that outline extruded by `thickness` along n (the panel's outward-thickness direction).
export type Frame = { o: V3; u: V3; v: V3; n: V3 };
export type PlacedPanel = { role: string; part: Part; frame: Frame };

// Fill colours per panel role (shared by both previews so they look the same).
export const ROLE_SHADE: Record<string, string> = {
  base: "#efe7d5",
  back: "#b3a487",
  left: "#c9bda2",
  right: "#a99c80",
  front: "#d6cab0",
};

const X: V3 = { x: 1, y: 0, z: 0 };
const Y: V3 = { x: 0, y: 1, z: 0 };
const Z: V3 = { x: 0, y: 0, z: 1 };

// The six panels of one tray in real assembled positions (Z up; base flush at z=0..t; walls
// z=0..wallHeight; side feet below z=0). zOff stacks trays by one wallHeight.
export function trayAssembly(parts: TrayParts, p: Params, d: Derived, zOff: number): PlacedPanel[] {
  const t = p.thickness;
  const ew = d.iw + 2 * t;
  const ed = d.id + 2 * t;
  const at = (x: number, y: number, z: number): V3 => ({ x, y, z: z + zOff });
  return [
    // base: interior footprint in X/Y at z in [0,t], extruded up (+Z)
    { role: "base", part: parts.base, frame: { o: at(t, t, 0), u: X, v: Y, n: Z } },
    // left wall: x in [0,t]; local x->depth(Y), local y->height(Z); extruded +X
    { role: "left", part: parts.side, frame: { o: at(0, t, 0), u: Y, v: Z, n: X } },
    // right wall: x in [ew-t, ew] (identical side panel)
    { role: "right", part: parts.side, frame: { o: at(ew - t, t, 0), u: Y, v: Z, n: X } },
    // back wall: y in [ed-t, ed]; local x->width(X), local y->height(Z); extruded +Y
    { role: "back", part: parts.back, frame: { o: at(t, ed - t, 0), u: X, v: Z, n: Y } },
    // front wall: y in [0,t] — two halves either side of the grab channel (same plane)
    { role: "front", part: parts.frontL, frame: { o: at(t, 0, 0), u: X, v: Z, n: Y } },
    { role: "front", part: parts.frontR, frame: { o: at(t, 0, 0), u: X, v: Z, n: Y } },
  ];
}
