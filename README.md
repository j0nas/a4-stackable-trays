# Stackable A4 paper trays — laser-cut generator

Parametric generator for **stackable, open-front A4 paper trays**, cut from sheet stock on an
**xTool P2**. It emits ready-to-cut **SVG** and **DXF** (one file per machine-bed sheet) plus a
manifest, with **zero runtime dependencies**.

Every tray is identical and self-locating: the feet of one tray drop into sockets on the tray
below, holding it elevated with the front open — so you can slide paper in and out of the lower
tray while stacked (classic office letter-tray behaviour).

![The web app: parameter sliders, live 3D model, and per-sheet nested cut files](docs/screenshot.png)

## Quick start

Requires **Node ≥ 23.6** (runs TypeScript natively — no build step):

```bash
node src/generate.ts                          # -> out/sheet-*.svg + .dxf + manifest.txt
node src/generate.ts --count 4 --depth 60     # 4 trays, 60 mm deep
node src/generate.ts --orientation landscape  # wide/shallow — nests with less waste
node src/generate.ts --thickness 5 --kerf 0.12
node src/generate.ts --honeycomb              # pack for the 556×280 honeycomb bed
```

Defaults give **3 trays** (18 parts) nested onto 600×305 mm bed sheets, plus two assembled
isometric previews (`preview-single.svg`, `preview-stack.svg`) for eyeballing the result. The
manifest lists a **stock rectangle** per sheet (that sheet's parts' bounding box) so you can
break a large sheet down on a saw first — cut each rectangle ~10 mm oversize and position
the design over it in xTool Studio.

### Interactive web app (Vite+ / Three.js)

```bash
vp install   # once
vp dev       # parametric web app at http://localhost:5173
vp build     # static build into dist/ (a self-contained generator you can host)
vp check     # format + lint + type-check
```

`vp dev` is the screenshot above: every parameter on sliders, a **live 3D model**, a running
**sheet-count / utilisation / part-count** readout, and **Generate cut files** that runs the
exact same pipeline as the CLI and offers the nested sheets as SVG/DXF downloads — or the whole
generation (all sheets + manifest + previews) as one dated **`.zip`** so downloads from
different runs can't get mixed up — all client-side, no server. The 3D model, the SVG previews, and the cut files are all derived from
one geometry via the shared `plan()` pipeline, so they can never drift.

## Parameters

All in millimetres. Defaults in parentheses; override any as a `--flag` or in the web app.

| Flag                       | Meaning                                                                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--count` (3)              | number of identical trays                                                                                                                                  |
| `--orientation` (portrait) | `portrait` (A4 long edge front-to-back) or `landscape` (across the front; less waste)                                                                      |
| `--a4Width` (210)          | paper short edge                                                                                                                                           |
| `--a4Length` (297)         | paper long edge                                                                                                                                            |
| `--clearance` (3)          | gap between paper and each interior wall                                                                                                                   |
| `--thickness` (6.8)        | material thickness                                                                                                                                         |
| `--kerf` (0.15)            | laser kerf (total width removed); compensation = kerf/2                                                                                                    |
| `--slotFit` (0.1)          | extra clearance added to notches/sockets for assembly                                                                                                      |
| `--depth` (35)             | usable paper depth above the base                                                                                                                          |
| `--frontHeight` (20)       | height of the low front wall                                                                                                                               |
| `--footHeight` (10)        | feet depth / socket depth (the stacking engagement)                                                                                                        |
| `--fingerWidth` (14)       | target finger width for the corner joints                                                                                                                  |
| `--baseTabWidth` (18)      | target finger width for the base-to-wall (bottom) joints                                                                                                   |
| `--tabProud` (0)           | extra length so fingers/tabs stand **proud** of each face — assemble, then sand the nubs flush to remove the charred edges (0 = flush)                     |
| `--edgeRadius` (0)         | round the exposed front-rim corners by this radius and open the scoop/socket concaves to a sanding-tool radius, so a sponge reaches every edge (0 = sharp) |
| `--scoopTopW` (80)         | grab channel width at the front top edge                                                                                                                   |
| `--scoopBotW` (54)         | grab channel width where it meets the floor                                                                                                                |
| `--grabDepth` (30)         | how far the base floor scoop cuts back from the front                                                                                                      |
| `--bedWidth` (600)         | machine working area, long axis                                                                                                                            |
| `--bedHeight` (305)        | machine working area, short axis                                                                                                                           |
| `--honeycomb`              | preset the bed to 556 × 280 (honeycomb panel)                                                                                                              |
| `--margin` (5)             | empty border kept around each sheet                                                                                                                        |
| `--partGap` (4)            | gap between parts                                                                                                                                          |
| `--outDir` (out)           | output directory                                                                                                                                           |

## Design

One tray = **6 finger-jointed panels**:

- **base** — finger-jointed into all four walls, with a rounded **grab scoop** cut into its
  front edge so you can reach under a stack of paper.
- **two identical side walls** — full height, each carrying two rounded **stacking feet** and
  matching top-edge **sockets** (feet and sockets share one profile, so a foot always seats).
- **back wall** — full height.
- **two front halves** — a low front split in two by a centred, trapezoidal **grab channel**
  (wider at the top) that lines up with the base scoop.

Every corner and the base are box joints; the press-fit holds it together, so glue is optional.

```
        feet drop into sockets of the tray below
   ┌───────────────────────────┐  ← upper tray base sits on the lower walls
   │  ▼ foot            foot ▼  │
 ──┴──┐                     ┌──┴──   ← lower tray top edge / sockets
      │   paper (A4)        │
      │ ___________________ │
  front split by grab channel    back (full height)
   (+ matching scoop in the floor)
```

## Nesting

The xTool P2 working area is **600 × 305 mm** on the slats (556 × 280 on the honeycomb panel,
`--honeycomb`). An A4 tray's base and side panels are ~315 mm long, which fits the 600 mm axis
but not the 305 mm one — so those parts can't stand upright and one tray needs ≥2 sheets.

All `count` trays are packed **together in one global Maximal-Rectangles pass** (each part may
rotate 90°), so off-cuts from one tray's parts are filled by another's. A final **true-shape
compaction pass** then slides each placed part toward the sheet origin until its real outline
(not its bounding box) meets a neighbour — so concave features interlock (a side wall's rounded
feet drop into the base's finger gaps) and the per-sheet stock rectangle shrinks further. It
only moves parts toward the origin, so the sheet count and the result stay deterministic.

`--orientation landscape` holds A4 with its long edge across the front, shrinking the side walls
enough to nest freely — typically one sheet per tray at low counts, at the cost of a wider,
shallower tray.

## Cutting in xTool Studio

1. Import `out/sheet-1.svg` (one file per sheet). The SVG carries real **mm** units — check a
   known edge measures its nominal length after import.
2. All lines are one cut colour (`#ff0000`); set them to **Cut** with your material settings. There
   is nothing to engrave.
3. The **DXF** files are identical geometry, a fallback for LightBurn / Fusion / etc.
4. Dry-fit one tray before cutting the rest. Joints too tight → raise `--slotFit` (or `--kerf`);
   too loose → lower it.

The generator self-checks on every run: joint counts match across mating panels, feet align
with sockets, no two parts overlap on a sheet, and every part fits the bed (else a warning and a
non-zero exit code).

## Layout

```
index.html      Vite+ entry for the parametric web app
src/
  params.ts     defaults + derived dimensions (pure / browser-safe)
  cli.ts        CLI flag parsing (Node-only)
  geometry.ts   points/contours, kerf offset, fillets, transforms
  tray.ts       the six panels (finger joints, feet, sockets, grab channel + floor scoop)
  assembly.ts   shared 3D placement of the panels (SVG preview + 3D viewer)
  layout.ts     MaxRects nesting (rotation + 5 rules) + true-shape compaction
  svg.ts        Part[] -> SVG (mm)
  dxf.ts        Part[] -> DXF R12 (mm, CUT layer)
  preview.ts    assembled isometric SVG preview
  plan.ts       shared pipeline: params -> validated, kerf'd, packed sheets + files + manifest
  generate.ts   CLI: parseArgs -> plan() -> write files to disk
  viewer/main.ts  web app: parameter controls + Three.js model + plan()-backed downloads
scripts/        dev helpers (debug-parts.ts renders each panel; check-kerf.ts asserts kerf direction)
```

The shared core is pure and browser-safe, imported by both the Node CLI (`generate.ts`) and the
web app (`viewer/main.ts`); only `cli.ts` and `generate.ts` are Node-only — which is what lets
the browser produce byte-identical cut files via the same `plan()`.
