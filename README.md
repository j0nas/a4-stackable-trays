# Stackable A4 paper trays — laser-cut generator

Parametric generator for **stackable, open-front A4 paper trays**, designed to be cut from
**6 mm plywood** on an **xTool P2**. It emits ready-to-cut **SVG** and **DXF** files, one
per machine-bed sheet, plus a manifest.

Built for organising different A4 papers next to an inkjet printer. Every tray is identical
and self-locating: the feet of one tray drop into sockets on the tray below, holding it
elevated with the front open so you can slide paper in and out of the lower tray while
stacked (classic office letter-tray behaviour).

## Requirements

- **Node.js ≥ 23.6** for the CLI generator (runs TypeScript natively — this repo uses
  Node 26, no build step). The generator has **zero runtime dependencies**.
- The interactive 3D viewer uses [Vite+](https://viteplus.dev) (`vp`) and **Three.js**.
  Install `vp` once (`curl -fsSL https://vite.plus | bash`), then `vp install`.

## Usage

```bash
pnpm install            # once, for the typecheck tooling (optional)
node src/generate.ts    # writes out/sheet-1.svg … + .dxf + manifest.txt
```

With defaults you get **3 trays** (18 parts) packed onto bed-sized sheets of 600×305 mm ply.

It also writes two **assembled isometric previews** (visualisation only, not for cutting):
`out/preview-single.svg` (one tray) and `out/preview-stack.svg` (the whole stack), so you can
eyeball the result — low scooped front, finger joints, feet-into-sockets stacking — before
cutting. Open them in any browser or image viewer.

The **`manifest.txt`** includes a **"Stock to cut" list** — the rectangle size for each sheet
(the bounding box of that sheet's parts), so you can break a large ply sheet down on a track
saw before cutting. Cut each rectangle ~10 mm oversize for the laser edge and position the
design over it in xTool Studio.

Override any parameter with a flag:

```bash
node src/generate.ts --count 4 --depth 60          # 4 trays, 60 mm deep
node src/generate.ts --orientation landscape        # wide/shallow trays — cuts with less waste
node src/generate.ts --thickness 5 --kerf 0.12      # different stock / kerf
node src/generate.ts --honeycomb                    # pack for the 556×280 honeycomb bed
node src/generate.ts --count 1 --outDir preview     # a single tray into ./preview
```

## Interactive web app (Vite+ / Three.js): preview, parameters & generate

`vp dev` opens a parametric web app at <http://localhost:5173> that does everything the CLI
does, in the browser:

- **Edit every parameter** (trays, sizes, material, joinery, grab scoop, machine bed) with
  sliders + number fields. The **3D model rebuilds live** as you drag, and a one-line summary
  shows the resulting **sheet count, material utilisation and part count** — so you can watch
  the layout "savings add up" as you change the tray count.
- **Generate cut files** runs the exact same pipeline as the CLI and shows the **nested sheets
  as thumbnails**, each labelled with the **stock rectangle to cut** for that sheet and **SVG +
  DXF download links** (plus the manifest and the assembled preview). Files download straight
  from the browser — no server, no build step.

Everything is **derived from one geometry**: the 3D model extrudes `buildTray()`'s outlines by
the `thickness` parameter via the shared `assembly.ts` transforms, and the downloads come from
the shared `plan()` pipeline — the same function `generate.ts` writes to disk. The 3D view, the
SVG previews, and the cut files can never drift.

```bash
vp dev      # parametric web app at http://localhost:5173 (live 3D + generate/download)
vp build    # static build into dist/ (a self-contained generator you can host)
vp check    # format + lint + type-check (oxfmt, oxlint, tsgo)
```

The viewer lives in `src/viewer/main.ts`; the page is `index.html`. `pnpm typecheck` still
runs `tsc --noEmit` if you prefer it over `vp check`.

> All `count` trays are nested **together in one global MaxRects pass** (in both the CLI and the
> web app), so off-cuts from one tray's parts are filled by another's — a batch packs tighter
> than trays packed one at a time.

## The machine (xTool P2)

| Surface             | Working area     |
| ------------------- | ---------------- |
| Slats (default)     | **600 × 305 mm** |
| Honeycomb panel     | 556 × 280 mm     |
| Max material height | 25 mm            |

Sources: [xTool P2 FAQ](https://support.xtool.com/article/825),
[honeycomb panel](https://support.xtool.com/article/1136).

An A4 sheet is 210 × 297 mm, so a tray's base and side panels are ~315 mm long — that fits
the 600 mm axis but **not** the 305 mm axis. The generator nests the parts onto bed-sized
sheets with the **Maximal Rectangles** algorithm (Jukka Jylänki, _"A Thousand Ways to Pack
the Bin"_), the standard high-quality 2D bin-packing heuristic: each part may rotate 90°, and
the packer tries five placement rules (the four classic ones plus a bounding-box-minimising
"compact" rule) across several decreasing sort orders. Because each sheet is cut as its own
**stock rectangle** (see below), it keeps the layout with the fewest sheets and then the
smallest **total stock area** — so it stands tall parts up beside the base and stacks small
ones rather than spreading the rectangle out. If a part can't fit the chosen bed it is listed
as a warning (use the slats, the front/rear pass-through, or smaller parameters).

MaxRects only sees each part's bounding box, so it leaves a full box-plus-gap of air around every
part even where the real outlines could mesh. A final **true-shape compaction pass** then slides
each placed part toward the sheet origin until its actual outline (not its box) meets a neighbour
or the border, keeping the inter-part gap — so concave features interlock (a side wall's rounded
feet drop into the base's finger gaps), shrinking the per-sheet stock rectangle a little further.
It only moves parts toward the origin, so the sheet count never changes and the result stays
deterministic.

In the default **portrait** orientation the base and both side walls are all ~315 mm long
(A4's 297 mm + walls), which exceeds the 305 mm short axis — so they can't be rotated upright,
and three such parts won't stack within the bed height. That forces ≥2 sheets even for one
tray. **`--orientation landscape`** holds the paper with its long edge across the front, which
shrinks the side walls to ~216 mm so they nest freely — typically one sheet per tray at low
counts (e.g. 1 tray: 2 sheets → 1; 3 trays: 4 → 3), at the cost of a wider, shallower tray.

## Design

One tray = **6 panels**, finger-jointed:

- **base** — sits flush at the bottom, **finger-jointed** into all four walls (the wall
  bottom edges are notched to receive the base's edge fingers). A centred, rounded **grab
  scoop** is cut back into its front edge so you can reach under a stack of paper from the front.
- **two side walls** — full height; carry two **stacking feet** each (rounded, spanning 2–3
  finger segments) and matching **sockets** notched into the top edge, plus finger joints to
  the front and back. Feet and sockets share one rounded profile so a foot always seats.
- **back wall** — full height.
- **two front halves** — a low front wall split in two by a centred, full-height trapezoidal
  **grab channel** with a softly **rounded mouth** (wider at the top, `scoopTopW`, narrowing to
  `scoopBotW` at the floor). The channel lines up with the base floor scoop, so a stack of
  paper is easy to grab from the front — including the lower trays while stacked.

Every joint is a finger (box) joint — corners _and_ the bottom. The two side walls are
**identical**; the two front halves are mirror images. The finger phases are chosen so every
joint mates; the finger immediately beside the grab channel is forced solid so the channel
walls land on solid wood. (The base is held by the press-fit finger joints; glue is optional,
as with the corners.)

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

## Parameters

All in millimetres unless noted. Defaults in parentheses.

| Flag                       | Meaning                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `--count` (3)              | number of identical trays                                                                              |
| `--orientation` (portrait) | `portrait` (long edge front-to-back) or `landscape` (long edge across the front; cuts with less waste) |
| `--a4Width` (210)          | paper short edge                                                                                       |
| `--a4Length` (297)         | paper long edge                                                                                        |
| `--clearance` (3)          | gap between paper and **each** interior wall (all four sides)                                          |
| `--thickness` (6.8)        | material thickness                                                                                     |
| `--kerf` (0.15)            | laser kerf (total width removed); compensation = kerf/2                                                |
| `--slotFit` (0.1)          | extra clearance added to notches/sockets for assembly                                                  |
| `--depth` (35)             | usable paper depth above the base                                                                      |
| `--frontHeight` (20)       | height of the low front wall                                                                           |
| `--footHeight` (10)        | feet depth / socket depth (the stacking engagement)                                                    |
| `--fingerWidth` (14)       | target finger width for the corner joints                                                              |
| `--baseTabWidth` (18)      | target finger width for the base-to-wall (bottom) joints                                               |
| `--scoopTopW` (80)         | grab channel width at the front top edge                                                               |
| `--scoopBotW` (54)         | grab channel width where it meets the floor (≈ scoop)                                                  |
| `--grabDepth` (30)         | how far the base floor scoop cuts back from the front                                                  |
| `--bedWidth` (600)         | machine working area, long axis                                                                        |
| `--bedHeight` (305)        | machine working area, short axis                                                                       |
| `--honeycomb`              | preset bed to 556 × 280 (honeycomb panel)                                                              |
| `--margin` (5)             | empty border kept around each sheet                                                                    |
| `--partGap` (4)            | gap between parts                                                                                      |
| `--outDir` (out)           | output directory                                                                                       |

## Cutting in xTool Studio

(xTool's software — formerly "xTool Creative Space / XCS".)

1. Import `out/sheet-1.svg` (one file per sheet). The SVG carries real **mm** units; check
   that a known edge measures its nominal length after import.
2. All lines are a single cut colour (`#ff0000`). Set them to **Cut** with your 6 mm-ply
   settings. There is nothing to engrave.
3. The **DXF** files are identical geometry as a fallback for LightBurn / Fusion / etc.
4. Dry-fit one tray before cutting the rest. If joints are too tight, raise `--slotFit`
   (or your `--kerf`); if loose, lower it.

## Verification helpers (dev)

- `node scripts/debug-parts.ts` — renders each panel to its own SVG in `dbg/`.
- `node scripts/check-kerf.ts` — asserts the kerf direction (outer boundary expands; notches end up larger than fingers).

The generator also self-checks on every run: joint counts match across mating panels, feet
align with sockets, no two parts overlap on a sheet, and every part fits the bed (else a
warning and a non-zero exit code).

## Layout

```
index.html      Vite+ entry for the parametric web app
src/
  params.ts     defaults + derived dimensions (pure / browser-safe)
  cli.ts        CLI flag parsing (Node-only)
  geometry.ts   points/contours, kerf offset, fillets, transforms
  tray.ts       the six panels (finger joints, feet, sockets, split-front grab channel + floor scoop)
  assembly.ts   shared 3D placement of the panels (SVG preview + 3D viewer)
  layout.ts     MaxRects nesting (rotation + 5 rules) + true-shape compaction of the stock rect
  svg.ts        Part[] -> SVG (mm)
  dxf.ts        Part[] -> DXF R12 (mm, CUT layer)
  preview.ts    assembled isometric SVG preview
  plan.ts       shared pipeline: params -> validated, kerf'd, packed sheets + files + manifest
  generate.ts   CLI: parseArgs -> plan() -> write files to disk
  viewer/
    main.ts     web app: parameter controls + Three.js model + plan()-backed generate/download
```

The shared core (`params`, `geometry`, `tray`, `assembly`, `layout`, `svg`, `dxf`, `preview`,
`plan`) is pure and browser-safe, imported by both the Node CLI (`generate.ts`) and the web app
(`viewer/main.ts`). Only `cli.ts` (flag parsing) and `generate.ts` (file I/O) are Node-only —
which is what lets the browser produce byte-identical cut files via the same `plan()`.
