// Verify kerf compensation for the (all-finger-joint) design.
// Every joint now lives on a panel's outer boundary, so kerf comp must EXPAND the outer
// path by kerf/2 (laser then cuts back to nominal). We check that on the base bbox, confirm
// the walls carry no holes (finger-jointed, not slotted), and report the resulting fit.
import { defaults, derive } from "../src/params.ts";
import { buildTray, fingerSpec } from "../src/tray.ts";
import { offsetPart, size } from "../src/geometry.ts";

const p = defaults;
const d = derive(p);
const { parts } = buildTray(p);

const nom = size(offsetPart(parts.base, 0));
const comp = size(offsetPart(parts.base, p.kerf / 2));
const grewW = comp.w - nom.w;
const grewH = comp.h - nom.h;

const seg = fingerSpec(d.id, p.baseTabWidth).seg; // base finger / wall notch nominal width

console.log(`base outer (nominal) : ${nom.w.toFixed(3)} x ${nom.h.toFixed(3)} mm`);
console.log(`base outer (kerf)    : ${comp.w.toFixed(3)} x ${comp.h.toFixed(3)} mm`);
console.log(
  `outer grew by        : ${grewW.toFixed(3)} x ${grewH.toFixed(3)} mm  (expect ~kerf=${p.kerf})`,
);
console.log(`base finger nominal  : ${seg.toFixed(3)} mm`);
console.log(
  `wall notch nominal   : ${(seg + p.slotFit).toFixed(3)} mm  (finger + slotFit ${p.slotFit})`,
);
console.log(`=> physical fit clearance: ${p.slotFit} mm (notch larger than finger)`);

const wallHoles =
  parts.side.holes.length +
  parts.frontL.holes.length +
  parts.frontR.holes.length +
  parts.back.holes.length;
const okExpand = grewW > p.kerf / 2 && grewH > p.kerf / 2; // outer must grow
const okNoHoles = wallHoles === 0; // walls are finger-jointed now, no slots

console.log(`\nouter boundary expands : ${okExpand ? "PASS" : "FAIL"}`);
console.log(`walls finger-jointed   : ${okNoHoles ? "PASS" : `FAIL (${wallHoles} holes)`}`);
if (!okExpand || !okNoHoles) process.exit(1);
