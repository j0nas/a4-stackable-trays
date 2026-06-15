// Assembled isometric preview (SVG). Folds each flat panel outline into its 3D position,
// projects with a 30° isometric, painter's-sorts the faces, and fills them with a little
// shading. Purely for visualisation — uses the nominal (un-kerfed) outlines.

import type { Params, Derived } from "./params.ts";
import type { TrayParts } from "./tray.ts";
import type { Pt, Contour } from "./geometry.ts";
import { trayAssembly, ROLE_SHADE, type V3, type Frame } from "./assembly.ts";

// Orthographic camera looking from the front-right and slightly above, so the low front
// wall, the grab scoop and the open gaps between stacked trays all face the viewer.
const AZ = (-50 * Math.PI) / 180; // azimuth: negative => from the front (-y) side
const EL = (28 * Math.PI) / 180; // elevation: a bit above
const DIR: V3 = { x: Math.cos(EL) * Math.cos(AZ), y: Math.cos(EL) * Math.sin(AZ), z: Math.sin(EL) };
const RIGHT: V3 = { x: -Math.sin(AZ), y: Math.cos(AZ), z: 0 };
const UP: V3 = {
  x: -Math.sin(EL) * Math.cos(AZ),
  y: -Math.sin(EL) * Math.sin(AZ),
  z: Math.cos(EL),
};
const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;

function project(P: V3): Pt {
  return { x: dot(P, RIGHT), y: -dot(P, UP) }; // SVG y is down
}

type Face = { role: string; outer: Pt[]; holes: Pt[][]; depth: number };

function toWorld(q: Pt, f: Frame): V3 {
  return {
    x: f.o.x + q.x * f.u.x + q.y * f.v.x,
    y: f.o.y + q.x * f.u.y + q.y * f.v.y,
    z: f.o.z + q.x * f.u.z + q.y * f.v.z,
  };
}

function makeFace(role: string, outer: Contour, holes: Contour[], f: Frame): Face {
  let dsum = 0;
  const proj = (c: Contour): Pt[] =>
    c.map((q) => {
      const W = toWorld(q, f);
      dsum += dot(W, DIR); // larger = closer to camera
      return project(W);
    });
  const o = proj(outer);
  const h = holes.map(proj);
  return { role, outer: o, holes: h, depth: dsum / outer.length };
}

function facesForTray(parts: TrayParts, p: Params, d: Derived, zOff: number): Face[] {
  // Shared placement (same source of truth as the Three.js viewer); the SVG preview uses
  // o/u/v and ignores the extrude normal n.
  return trayAssembly(parts, p, d, zOff).map((pp) =>
    makeFace(pp.role, pp.part.outer, pp.part.holes, pp.frame),
  );
}

function pathData(c: Pt[]): string {
  return c.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(2)},${q.y.toFixed(2)}`).join(" ") + " Z";
}

export function previewSvg(
  parts: TrayParts,
  p: Params,
  d: Derived,
  trays: number,
  title: string,
): string {
  const faces: Face[] = [];
  for (let k = 0; k < trays; k++) faces.push(...facesForTray(parts, p, d, k * d.wallHeight));
  faces.sort((a, b) => a.depth - b.depth); // farthest first (painter's)

  // bounds
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const fc of faces)
    for (const q of fc.outer) {
      if (q.x < minX) minX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.x > maxX) maxX = q.x;
      if (q.y > maxY) maxY = q.y;
    }
  const pad = 12;
  const w = maxX - minX + 2 * pad;
  const h = maxY - minY + 2 * pad + 16;
  const tx = -minX + pad;
  const ty = -minY + pad + 16;

  const body = faces
    .map((fc) => {
      const d2 = [pathData(fc.outer), ...fc.holes.map(pathData)].join(" ");
      const fill = ROLE_SHADE[fc.role] ?? "#cccccc";
      return `  <path d="${d2}" fill="${fill}" fill-rule="evenodd" stroke="#5d4f38" stroke-width="0.5" stroke-linejoin="round"/>`;
    })
    .join("\n");

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w.toFixed(0)}" height="${h.toFixed(0)}" viewBox="0 0 ${w.toFixed(1)} ${h.toFixed(1)}">`,
    `  <rect x="0" y="0" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="#fbfaf7"/>`,
    `  <text x="${pad}" y="14" font-family="sans-serif" font-size="11" fill="#5d4f38">${title}</text>`,
    `  <g transform="translate(${tx.toFixed(2)},${ty.toFixed(2)})">`,
    body,
    `  </g>`,
    `</svg>`,
    ``,
  ].join("\n");
}
