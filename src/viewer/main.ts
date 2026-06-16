// Interactive 3D preview AND cut-file generator, built from the SAME geometry as the cut files.
// Parameter controls drive buildTray()/trayAssembly() for the live 3D model and plan() for the
// nested sheets — no duplicated logic, no reinvented parameters. "Generate" runs the same plan()
// the CLI uses and offers the resulting SVG/DXF/manifest as downloads.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { defaults, derive, type Params } from "../params.ts";
import { buildTray } from "../tray.ts";
import { trayAssembly, ROLE_SHADE, type PlacedPanel } from "../assembly.ts";
import { plan, type PlanFile } from "../plan.ts";
import { makeZip } from "../zip.ts";
import { clearParams, loadParams, saveParams } from "./storage.ts";

const params: Params = loadParams(defaults); // restore the last session's settings, if any
const SHOWN_CAP = 8; // cap trays rendered in 3D (layout still uses the full count)

// ---- three.js scene ----
const app = document.getElementById("app")!;
const scene = new THREE.Scene();
scene.background = new THREE.Color("#eef1f4");

const camera = new THREE.PerspectiveCamera(45, 1, 1, 100000);
camera.up.set(0, 0, 1); // our world is Z-up

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
app.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

scene.add(new THREE.AmbientLight(0xffffff, 0.65));
const key = new THREE.DirectionalLight(0xffffff, 1.0);
key.position.set(0.8, -1, 1.4);
scene.add(key);
const fill = new THREE.DirectionalLight(0xffffff, 0.3);
fill.position.set(-1, 0.7, 0.4);
scene.add(fill);

const materials: Record<string, THREE.MeshStandardMaterial> = {};
for (const [role, hex] of Object.entries(ROLE_SHADE)) {
  materials[role] = new THREE.MeshStandardMaterial({
    color: new THREE.Color(hex),
    roughness: 0.85,
    metalness: 0.0,
  });
}
const edgeMat = new THREE.LineBasicMaterial({ color: 0x4a4030, transparent: true, opacity: 0.55 });

function panelMesh(pp: PlacedPanel, thickness: number): THREE.Mesh {
  const shape = new THREE.Shape();
  pp.part.outer.forEach((q, i) => (i === 0 ? shape.moveTo(q.x, q.y) : shape.lineTo(q.x, q.y)));
  shape.closePath();
  for (const hole of pp.part.holes) {
    const path = new THREE.Path();
    hole.forEach((q, i) => (i === 0 ? path.moveTo(q.x, q.y) : path.lineTo(q.x, q.y)));
    path.closePath();
    shape.holes.push(path);
  }
  const geom = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  const mesh = new THREE.Mesh(geom, materials[pp.role] ?? materials["base"]!);
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geom, 20), edgeMat));
  const { u, v, n, o } = pp.frame;
  mesh.applyMatrix4(
    new THREE.Matrix4()
      .makeBasis(
        new THREE.Vector3(u.x, u.y, u.z),
        new THREE.Vector3(v.x, v.y, v.z),
        new THREE.Vector3(n.x, n.y, n.z),
      )
      .setPosition(o.x, o.y, o.z),
  );
  return mesh;
}

let group: THREE.Group | null = null;

function disposeGroup(g: THREE.Group): void {
  g.traverse((obj) => {
    const m = obj as THREE.Mesh | THREE.LineSegments;
    if (m.geometry) m.geometry.dispose();
  });
}

// Rebuild the 3D model from the current params. Throws on invalid params (caller handles).
function buildModel(explode: boolean): void {
  const d = derive(params);
  const { parts } = buildTray(params);
  if (group) {
    scene.remove(group);
    disposeGroup(group);
  }
  group = new THREE.Group();
  const shown = Math.min(params.count, SHOWN_CAP);
  const pitch = d.wallHeight + (explode ? d.wallHeight * 0.6 : 0);
  for (let k = 0; k < shown; k++) {
    for (const pp of trayAssembly(parts, params, d, k * pitch)) {
      group.add(panelMesh(pp, params.thickness));
    }
  }
  scene.add(group);
}

let framed = false;
function frameCamera(force: boolean): void {
  if (!group) return;
  const box = new THREE.Box3().setFromObject(group);
  const center = box.getCenter(new THREE.Vector3());
  const radius = box.getSize(new THREE.Vector3()).length() / 2;
  const dist = (radius / Math.sin((camera.fov * Math.PI) / 180 / 2)) * 1.05;
  camera.near = Math.max(1, dist / 200);
  camera.far = dist * 200;
  camera.updateProjectionMatrix();
  if (force || !framed) {
    const dir = new THREE.Vector3(1, -1, 0.75).normalize();
    camera.position.copy(center).add(dir.multiplyScalar(dist));
    framed = true;
  }
  controls.target.copy(center);
  controls.update();
}

function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});

// ---- parameter controls ----
type Item = { key: keyof Params; label: string; min: number; max: number; step: number };
const GROUPS: { title: string; items: Item[] }[] = [
  { title: "Trays", items: [{ key: "count", label: "Number of trays", min: 1, max: 40, step: 1 }] },
  {
    title: "Tray size (mm)",
    items: [
      { key: "depth", label: "Usable depth", min: 10, max: 200, step: 1 },
      { key: "frontHeight", label: "Front wall height", min: 8, max: 150, step: 1 },
      { key: "footHeight", label: "Foot / socket depth", min: 3, max: 40, step: 1 },
      { key: "clearance", label: "Paper clearance", min: 0, max: 15, step: 0.5 },
    ],
  },
  {
    title: "Material (mm)",
    items: [
      { key: "thickness", label: "Thickness", min: 2, max: 12, step: 0.1 },
      { key: "kerf", label: "Laser kerf", min: 0, max: 0.5, step: 0.01 },
      { key: "slotFit", label: "Slot fit clearance", min: 0, max: 0.5, step: 0.01 },
    ],
  },
  {
    title: "Joinery (mm)",
    items: [
      { key: "fingerWidth", label: "Corner finger width", min: 6, max: 40, step: 1 },
      { key: "baseTabWidth", label: "Base finger width", min: 8, max: 40, step: 1 },
      { key: "tabProud", label: "Finger overhang (sand flush)", min: 0, max: 3, step: 0.1 },
      { key: "edgeRadius", label: "Edge rounding (sanding)", min: 0, max: 8, step: 0.5 },
    ],
  },
  {
    title: "Grab scoop (mm)",
    items: [
      { key: "scoopTopW", label: "Scoop width (top)", min: 20, max: 200, step: 1 },
      { key: "scoopBotW", label: "Scoop width (floor)", min: 10, max: 200, step: 1 },
      { key: "grabDepth", label: "Floor scoop depth", min: 10, max: 200, step: 1 },
    ],
  },
  {
    title: "Machine / layout (mm)",
    items: [
      { key: "bedWidth", label: "Bed width", min: 100, max: 1200, step: 1 },
      { key: "bedHeight", label: "Bed height", min: 100, max: 1200, step: 1 },
      { key: "margin", label: "Sheet margin", min: 0, max: 30, step: 1 },
      { key: "partGap", label: "Part gap", min: 0, max: 30, step: 1 },
    ],
  },
];

const controlsEl = document.getElementById("controls")!;
const statusEl = document.getElementById("status")!;
const dimsEl = document.getElementById("dims")!;
const resultsEl = document.getElementById("results")!;
const explodeEl = document.getElementById("explode") as HTMLInputElement;

// One resync per control: pushes the current params value back into its slider + text box. Used
// by "Reset to defaults" to refresh every field after params is rewritten.
const syncers: (() => void)[] = [];

for (const g of GROUPS) {
  const gd = document.createElement("div");
  gd.className = "group";
  const gt = document.createElement("div");
  gt.className = "gtitle";
  gt.textContent = g.title;
  gd.appendChild(gt);
  for (const item of g.items) {
    const row = document.createElement("div");
    row.className = "row";
    const label = document.createElement("label");
    label.textContent = item.label;
    const range = document.createElement("input");
    range.type = "range";
    range.min = String(item.min);
    range.max = String(item.max);
    range.step = String(item.step); // slider snaps to a coarse step for easy dragging
    range.value = String(params[item.key]);

    // The value box is a plain TEXT field, not <input type="number">. A number input only
    // accepts the decimal separator of the browser locale (so it silently drops "," or "."),
    // and reports its .value as "" for a half-typed "6." — which our old writeback then used to
    // wipe the field. As text we parse it ourselves, accept BOTH "," and ".", and never rewrite
    // the box mid-type, so the caret and partial input survive.
    const num = document.createElement("input");
    num.type = "text";
    num.inputMode = "decimal";
    num.setAttribute("aria-label", item.label);
    num.value = String(params[item.key]);

    const parse = (raw: string): number => Number(raw.replace(",", "."));
    const clamp = (v: number): number => Math.min(item.max, Math.max(item.min, v));
    const tidy = (v: number): string => String(Number(v.toFixed(4))); // 6.9000001 -> "6.9"

    // Commit a value to the model. `syncBox` rewrites the number field (slider drags, arrow
    // keys); plain typing leaves the box alone so a partial entry like "6." isn't clobbered.
    const commit = (raw: string, syncBox: boolean): void => {
      if (raw.trim() === "") return; // mid-edit empty -> leave it, don't snap to 0
      const v = parse(raw);
      if (!Number.isFinite(v)) return;
      (params[item.key] as number) = v;
      range.value = String(v);
      if (syncBox) num.value = tidy(v);
      refresh();
    };

    range.addEventListener("input", () => commit(range.value, true));
    num.addEventListener("input", () => commit(num.value, false));
    num.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault(); // restore spinner-style nudging a text field otherwise lacks
      const cur = parse(num.value);
      const base = Number.isFinite(cur) ? cur : (params[item.key] as number);
      const v = clamp(
        Math.round((base + (e.key === "ArrowUp" ? item.step : -item.step)) / item.step) * item.step,
      );
      num.value = tidy(v);
      commit(num.value, false);
    });
    num.addEventListener("blur", () => {
      if (num.value.trim() === "") {
        num.value = tidy(params[item.key] as number); // restore last good value
        return;
      }
      const v = clamp(parse(num.value)); // tidy + clamp once the user leaves the field
      num.value = Number.isFinite(v) ? tidy(v) : tidy(params[item.key] as number);
      commit(num.value, false);
    });
    syncers.push(() => {
      range.value = String(params[item.key]);
      num.value = tidy(params[item.key] as number);
    });
    row.append(label, range, num);
    gd.appendChild(row);
  }
  controlsEl.appendChild(gd);
}

explodeEl.addEventListener("change", () => safeBuild());

const landscapeEl = document.getElementById("landscape") as HTMLInputElement;
landscapeEl.checked = params.orientation === "landscape";
landscapeEl.addEventListener("change", () => {
  params.orientation = landscapeEl.checked ? "landscape" : "portrait";
  refresh();
  frameCamera(true); // footprint changes a lot — recentre
});

// Reset every parameter to its default and forget the persisted settings, so a later reload tracks
// the current defaults rather than a saved snapshot. refresh(false) rebuilds without re-persisting.
document.getElementById("reset")!.addEventListener("click", () => {
  Object.assign(params, defaults); // keep the same object reference the controls close over
  clearParams();
  for (const sync of syncers) sync();
  landscapeEl.checked = params.orientation === "landscape";
  refresh(false);
  frameCamera(true);
});

// ---- refresh (live 3D + layout summary) ----
function safeBuild(): boolean {
  try {
    buildModel(explodeEl.checked);
    frameCamera(false);
    return true;
  } catch (e) {
    statusEl.className = "err";
    statusEl.textContent = `⚠ ${(e as Error).message}`;
    return false;
  }
}

function refresh(persist = true): void {
  if (persist) saveParams(params); // persist the current settings on every change (incl. invalid)
  resultsEl.innerHTML = ""; // params changed → previous cut files are stale
  if (!safeBuild()) return;
  const d = derive(params);
  dimsEl.textContent = `Interior ${d.iw}×${d.id}×${d.wallHeight} mm · ${params.thickness} mm${
    params.count > SHOWN_CAP ? ` · showing ${SHOWN_CAP} of ${params.count} in 3D` : ""
  }`;
  try {
    const r = plan(params);
    const w = r.warnings.length;
    statusEl.className = w ? "err" : "ok";
    statusEl.textContent = w
      ? `⚠ ${r.warnings.length} part(s) don't fit the bed`
      : `${r.stats.sheetCount} sheet(s) · ${r.stats.utilizationPct.toFixed(0)}% used · ${r.stats.totalParts} parts`;
  } catch (e) {
    statusEl.className = "err";
    statusEl.textContent = `⚠ ${(e as Error).message}`;
  }
}

// ---- generate: full plan() with downloadable files + nested-sheet thumbnails ----
const dataUri = (f: PlanFile): string =>
  `data:${f.mime};charset=utf-8,${encodeURIComponent(f.content)}`;

// Display-only: the cut files use a 0.1 mm hairline stroke (too faint shrunk to a thumbnail), so
// bolden the stroke for the on-screen preview. The download links keep the exact cut file.
function thumbUri(svg: string): string {
  const bold = svg
    .replace(/stroke-width="[^"]*"/g, 'stroke-width="1"')
    .replace(/vector-effect="non-scaling-stroke"/g, "");
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(bold)}`;
}

function link(f: PlanFile): HTMLAnchorElement {
  const a = document.createElement("a");
  a.href = dataUri(f);
  a.download = f.name;
  a.textContent = f.name;
  return a;
}

// YYYYMMDD-HHMMSS, for naming a download so two generations never collide.
function stamp(): string {
  const d = new Date();
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// Bundle a whole generation (every sheet + manifest + previews) into one dated .zip, with the
// files nested under a folder of the same name so unzipping different generations never mixes
// downloads. Built on click so the timestamp reflects the download and no blob URL is leaked.
function downloadZip(r: ReturnType<typeof plan>): void {
  const base = `a4-trays-${r.params.count}x-${stamp()}`;
  const entries = r.files.map((f) => ({ name: `${base}/${f.name}`, content: f.content }));
  const blob = new Blob([makeZip(entries)], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${base}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

document.getElementById("generate")!.addEventListener("click", () => {
  resultsEl.innerHTML = "";
  let r: ReturnType<typeof plan>;
  try {
    r = plan(params);
  } catch (e) {
    statusEl.className = "err";
    statusEl.textContent = `⚠ ${(e as Error).message}`;
    return;
  }
  const head = document.createElement("div");
  head.style.fontWeight = "600";
  head.style.marginTop = "8px";
  head.textContent = `${r.stats.sheetCount} sheet(s) · ${r.stats.utilizationPct.toFixed(0)}% material used`;
  resultsEl.appendChild(head);

  const note = document.createElement("div");
  note.style.fontSize = "11px";
  note.style.color = "#8a8068";
  note.textContent = "Stock = the rectangle to cut per sheet (≈10 mm oversize for the laser edge).";
  resultsEl.appendChild(note);

  if (r.warnings.length) {
    const warn = document.createElement("div");
    warn.className = "err";
    warn.style.fontSize = "11px";
    warn.textContent = r.warnings.join("  ");
    resultsEl.appendChild(warn);
  }

  const zipBtn = document.createElement("button");
  zipBtn.id = "zipall";
  zipBtn.type = "button";
  zipBtn.textContent = `⬇ Download all (.zip) — ${r.files.length} files`;
  zipBtn.addEventListener("click", () => downloadZip(r));
  resultsEl.appendChild(zipBtn);

  const byName = (n: string): PlanFile | undefined => r.files.find((f) => f.name === n);
  const topLinks = document.createElement("div");
  topLinks.className = "dl";
  const manifest = byName("manifest.txt");
  const previewStack = byName("preview-stack.svg");
  if (manifest) topLinks.appendChild(link(manifest));
  if (previewStack) topLinks.appendChild(link(previewStack));
  resultsEl.appendChild(topLinks);

  // one block per nested sheet: thumbnail + svg/dxf download links
  r.stats.perSheet.forEach((s) => {
    const svg = byName(`sheet-${s.index}.svg`);
    const dxf = byName(`sheet-${s.index}.dxf`);
    if (!svg) return;
    const block = document.createElement("div");
    block.className = "sheet";
    const cap = document.createElement("div");
    cap.style.fontSize = "11px";
    cap.textContent = `sheet ${s.index} — stock ${Math.ceil(s.cutW)}×${Math.ceil(s.cutH)} mm · ${s.parts} parts`;
    const img = document.createElement("img");
    img.src = thumbUri(svg.content);
    img.alt = `sheet ${s.index} layout`;
    const dl = document.createElement("div");
    dl.className = "dl";
    dl.appendChild(link(svg));
    if (dxf) dl.appendChild(link(dxf));
    block.append(cap, img, dl);
    resultsEl.appendChild(block);
  });
});

// initial render
explodeEl.checked = false;
refresh();
frameCamera(true);
