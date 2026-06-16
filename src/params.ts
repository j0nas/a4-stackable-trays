// Parameters for the stackable A4 tray generator. Pure/browser-safe: this module is shared
// by the Node CLI generator and the browser 3D viewer, so it must not import Node built-ins.
// CLI flag parsing lives in cli.ts (Node-only).

export type Orientation = "portrait" | "landscape";

export type Params = {
  // Paper + fit
  a4Width: number; // mm, short edge of A4 (210)
  a4Length: number; // mm, long edge of A4 (297)
  // How the paper sits in the tray. portrait = long edge runs front-to-back (deep, narrow front);
  // landscape = long edge runs across the front (wide, shallow). Landscape usually cuts with far
  // less waste, because the side walls become short enough to rotate freely when nesting.
  orientation: Orientation;
  clearance: number; // mm gap between paper and each interior wall (all four sides)

  // Material + cut
  thickness: number; // mm material thickness
  kerf: number; // mm laser kerf (total width removed); compensation = kerf/2
  slotFit: number; // mm extra clearance added to slots/sockets for assembly

  // Tray heights (all relative to the interior floor reference y=0 at the wall bottom)
  depth: number; // mm usable paper depth (above the base, which sits flush at the bottom)
  frontHeight: number; // mm height of the low front wall

  // Stacking feet / sockets (on the two side walls; feet are auto-placed on finger segments)
  footHeight: number; // mm feet protrude below the wall bottom / socket depth from the top

  // Joinery
  fingerWidth: number; // mm target finger width for corner joints
  baseTabWidth: number; // mm target finger width for the base-to-wall (bottom) joints
  // mm extra length on every finger/tab beyond the mating panel's face, so the teeth stand
  // PROUD after assembly. Sand the protruding nubs flush to take off the charred laser end-grain
  // (better look + far less burnt smell). 0 = flush (teeth end level with the face, the default).
  tabProud: number;
  // mm fillet radius for the exposed convex corners (the open-front rim) when > 0; also opens the
  // concave scoop/socket corners to a sanding-tool radius so a sponge reaches every edge.
  // 0 = sharp corners, byte-identical to the un-rounded output (the default).
  edgeRadius: number;

  // Front grab channel: a centred trapezoid cut FULL height through the front wall, so the
  // front splits into two pieces. A matching scoop is cut into the base floor (so a stack of
  // paper can be grabbed from the front).
  scoopTopW: number; // mm channel width at the front top edge
  scoopBotW: number; // mm channel width where it meets the floor (~= the base scoop width)
  grabDepth: number; // mm how far the base floor scoop cuts back from the front edge

  // Output / layout
  count: number; // number of identical trays to generate
  bedWidth: number; // mm machine working area (long axis)
  bedHeight: number; // mm machine working area (short axis)
  margin: number; // mm empty margin around each sheet
  partGap: number; // mm gap between parts
  outDir: string; // output directory
};

export const defaults: Params = {
  a4Width: 210,
  a4Length: 297,
  orientation: "portrait",
  clearance: 3,

  thickness: 6.8,
  kerf: 0.15,
  slotFit: 0.1,

  depth: 35,
  frontHeight: 20,

  footHeight: 10,

  fingerWidth: 14,
  baseTabWidth: 18,
  tabProud: 0,
  edgeRadius: 0,

  scoopTopW: 80,
  scoopBotW: 54,
  grabDepth: 30,

  count: 3,
  bedWidth: 600,
  bedHeight: 305,
  margin: 5,
  partGap: 4,
  outDir: "out",
};

// Derived dimensions used everywhere downstream.
export type Derived = {
  iw: number; // interior width (left-right)
  id: number; // interior depth (front-back)
  wallHeight: number; // full side/back wall height (y=0 floor reference to top)
};

export function derive(p: Params): Derived {
  // Which paper edge runs across the front vs front-to-back depends on the orientation.
  const acrossFront = p.orientation === "landscape" ? p.a4Length : p.a4Width;
  const frontToBack = p.orientation === "landscape" ? p.a4Width : p.a4Length;
  return {
    iw: acrossFront + 2 * p.clearance,
    id: frontToBack + 2 * p.clearance,
    wallHeight: p.thickness + p.depth, // base sits flush at the bottom (z in [0, t])
  };
}

// Numeric flags (consumed by cli.ts). Kept here as pure data alongside the Params shape.
export const numericKeys: (keyof Params)[] = [
  "a4Width",
  "a4Length",
  "clearance",
  "thickness",
  "kerf",
  "slotFit",
  "depth",
  "frontHeight",
  "footHeight",
  "fingerWidth",
  "baseTabWidth",
  "tabProud",
  "edgeRadius",
  "scoopTopW",
  "scoopBotW",
  "grabDepth",
  "count",
  "bedWidth",
  "bedHeight",
  "margin",
  "partGap",
];
