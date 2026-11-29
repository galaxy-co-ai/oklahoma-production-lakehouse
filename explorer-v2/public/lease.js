// Lease view: one well, descended to the pad. Modes swap the rendering,
// never the data. All five modes are live: SATELLITE and BLUEPRINT
// (slice 5), X-RAY and FLOW (slice 6), EXPLODED (slice 7).
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createPumpjack } from "./parts/pumpjack.js";
import { createBattery } from "./parts/battery.js";

const $ = (id) => document.getElementById(id);
const fmt = (n) => (n === null || n === undefined ? "--" : Math.round(n).toLocaleString("en-US"));
const FT2M = 0.3048;
const api = new URLSearchParams(location.search).get("api");

const STATUS_CLASS = { AC: "ok", ND: "warn", SP: "warn", EX: "warn", TA: "warn", PA: "dim", NE: "dim" };
const STATUS_WORD = { AC: "ACTIVE", PA: "PLUGGED + ABANDONED", ND: "NEW DRILL", SP: "SHUT IN", EX: "EXPIRED", TA: "TEMP ABANDONED", NE: "NEW" };

let data = null;
let activeComp = null;

/* ---------------- record rail ---------------- */
function renderRecord() {
  const w = data.well;
  $("well-name").textContent = (w.name || "UNNAMED") + (w.num ? " " + w.num : "");
  $("well-api").textContent = "API " + w.api + " · " + (w.county || "") + " COUNTY";
  const pill = $("well-status");
  pill.textContent = STATUS_WORD[w.status] || w.status;
  pill.className = "pill " + (STATUS_CLASS[w.status] || "dim");
  const plss = [w.section ? "SEC " + w.section : "", w.township || "", w.range || ""].filter(Boolean).join(" · ");
  $("record").innerHTML = [
    ["County", w.county || "--"],
    ["Status", STATUS_WORD[w.status] || w.status],
    ["Type", w.type || "--"],
    ["PLSS", plss || "--"],
    ["Meridian", w.meridian || "--"],
    ["Surface", w.lat !== null ? w.lat.toFixed(5) + ", " + w.lon.toFixed(5) : "--"],
    ["Completions", String(data.completions.length)],
  ].map(([k, v]) => '<div class="kv"><span class="k">' + k + '</span><span class="v">' + v + "</span></div>").join("")
    + (w.recordsUrl ? '<div class="kv"><span class="k">OCC record</span><span class="v mono"><a href="' + w.recordsUrl + '" target="_blank" rel="noopener" style="color:var(--signal);text-decoration:none">open filing</a></span></div>' : "");
  if (w.status === "PA") {
    $("honesty").innerHTML += " This well is plugged and abandoned: the surface kit is shown parked. In the field it would be removed and the location restored.";
  }
}
function renderCompletions() {
  $("completions").innerHTML = data.completions.map((c, i) => `
    <div class="comp${c === activeComp ? " active" : ""}" data-i="${i}">
      <div class="comp-head"><span class="comp-form">${c.formation || "UNKNOWN"}</span><span class="comp-date">${(c.compDate || "").slice(0, 10)}</span></div>
      <div class="comp-grid">
        <div><div class="ck">Oil IP</div><div class="cv">${fmt(c.oil)} <span style="color:var(--faint);font-size:9.5px">BBL/D</span></div></div>
        <div><div class="ck">Gas IP</div><div class="cv">${fmt(c.gas)} <span style="color:var(--faint);font-size:9.5px">MCF/D</span></div></div>
        <div><div class="ck">Water IP</div><div class="cv">${fmt(c.water)} <span style="color:var(--faint);font-size:9.5px">BBL/D</span></div></div>
        <div><div class="ck">MD</div><div class="cv">${fmt(c.mdFt)} FT</div></div>
        <div><div class="ck">TVD</div><div class="cv">${fmt(c.tvdFt)} FT</div></div>
        <div><div class="ck">Lateral</div><div class="cv">${fmt(c.lateralFt)} FT</div></div>
      </div>
      <div style="margin-top:7px; display:flex; gap:5px">
        ${c.frac ? '<span class="tag frac">FRAC</span>' : ""}${c.acid ? '<span class="tag">ACID</span>' : ""}
        ${c.choke ? '<span class="tag">CHOKE ' + c.choke + "</span>" : ""}
      </div>
    </div>`).join("") || '<div style="color:var(--muted); font-size:12px">No completion records in silver for this API.</div>';
  document.querySelectorAll(".comp").forEach((el) => {
    el.addEventListener("click", () => {
      activeComp = data.completions[Number(el.dataset.i)];
      renderCompletions();
      buildProfile();
      buildEarth();
      buildFlow();
      buildExploded();
      applyModeVisibility();
    });
  });
}

/* ---------------- scene ---------------- */
let renderer, scene, camera, controls, jack, satGroup, bpGroup, profileGroup, xrayGroup, flowGroup, flowCurve, flowParts, explodedGroup;
let boreTop = null; // world position of the wellhead, set in buildScene
let callouts = [];
const tweens = [];
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
function flyTo(pos, tgt, dur = 1600) {
  const p0 = camera.position.clone(), t0 = controls.target.clone();
  tweens.push({ t0: performance.now(), dur, fn: (k) => { camera.position.lerpVectors(p0, pos, k); controls.target.lerpVectors(t0, tgt, k); } });
}
function addCallout(html, anchorFn, cls, modes) {
  const el = document.createElement("div");
  el.className = "callout" + (cls ? " " + cls : "");
  el.innerHTML = html;
  el.style.display = "none";
  $("labels").appendChild(el);
  const entry = { el, anchorFn, modes };
  callouts.push(entry);
  return entry;
}

function buildScene() {
  const stage = $("stage");
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  stage.insertBefore(renderer.domElement, $("labels"));
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x04070a);
  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 3000);
  camera.position.set(85, 55, 85);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.minDistance = 6;
  controls.maxDistance = 700;
  controls.target.set(0, 1, 0);
  scene.add(new THREE.HemisphereLight(0xbdd0e8, 0x201812, 0.75));
  const key = new THREE.DirectionalLight(0xfff1dd, 1.5);
  key.position.set(-60, 90, 30);
  scene.add(key);

  const w = data.well;

  /* --- satellite ground: Esri World Imagery, 3x3 tiles at zoom 17 --- */
  satGroup = new THREE.Group();
  const z = 17, n = Math.pow(2, z);
  const latR = (w.lat * Math.PI) / 180;
  const xt = ((w.lon + 180) / 360) * n;
  const yt = ((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n;
  const cx = Math.floor(xt), cy = Math.floor(yt), fx = xt - cx, fy = yt - cy;
  const mpt = (156543.03392 * Math.cos(latR) / n) * 256; // meters per tile
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin("anonymous");
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const url = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/" + z + "/" + (cy + j) + "/" + (cx + i);
    const mat = new THREE.MeshBasicMaterial({ color: 0x141a20, fog: false });
    const tile = new THREE.Mesh(new THREE.PlaneGeometry(mpt, mpt), mat);
    tile.rotation.x = -Math.PI / 2;
    tile.position.set((i + 0.5 - fx) * mpt, 0, (j + 0.5 - fy) * mpt);
    loader.load(url, (tex) => { tex.colorSpace = THREE.SRGBColorSpace; mat.map = tex; mat.color.set(0xffffff); mat.needsUpdate = true; });
    satGroup.add(tile);
  }
  const dimmer = new THREE.Mesh(new THREE.PlaneGeometry(mpt * 3, mpt * 3), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, fog: false }));
  dimmer.rotation.x = -Math.PI / 2;
  dimmer.position.y = 0.04;
  satGroup.add(dimmer);
  // PLSS section square, approximate, centered on the wellhead
  const MILE = 1609.34;
  const sq = [
    new THREE.Vector3(-MILE / 2, 0.12, -MILE / 2), new THREE.Vector3(MILE / 2, 0.12, -MILE / 2),
    new THREE.Vector3(MILE / 2, 0.12, MILE / 2), new THREE.Vector3(-MILE / 2, 0.12, MILE / 2),
  ];
  const plss = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(sq), new THREE.LineBasicMaterial({ color: 0xe8eaed, transparent: true, opacity: 0.4 }));
  satGroup.add(plss);
  scene.add(satGroup);
  const plssLabel = ["SEC " + (w.section || "?"), w.township || "", w.range || "", "GRID APPROXIMATE"].filter(Boolean).join(" · ");
  addCallout(plssLabel, () => new THREE.Vector3(-MILE / 2, 1, -MILE / 2), "plss", ["satellite"]);

  /* --- blueprint ground --- */
  bpGroup = new THREE.Group();
  const gridCanvas = document.createElement("canvas");
  gridCanvas.width = gridCanvas.height = 256;
  const gg = gridCanvas.getContext("2d");
  gg.fillStyle = "#0b1220"; gg.fillRect(0, 0, 256, 256);
  gg.strokeStyle = "rgba(160,190,235,0.07)"; gg.lineWidth = 1;
  for (let i = 0; i <= 256; i += 16) { gg.beginPath(); gg.moveTo(i, 0); gg.lineTo(i, 256); gg.stroke(); gg.beginPath(); gg.moveTo(0, i); gg.lineTo(256, i); gg.stroke(); }
  gg.strokeStyle = "rgba(160,190,235,0.16)";
  gg.strokeRect(0.5, 0.5, 255, 255);
  const gridTex = new THREE.CanvasTexture(gridCanvas);
  gridTex.wrapS = gridTex.wrapT = THREE.RepeatWrapping;
  gridTex.repeat.set(60, 60);
  const bpGround = new THREE.Mesh(new THREE.PlaneGeometry(1500, 1500), new THREE.MeshBasicMaterial({ map: gridTex, fog: false }));
  bpGround.rotation.x = -Math.PI / 2;
  bpGroup.add(bpGround);
  bpGroup.visible = false;
  scene.add(bpGroup);

  /* --- the pad: library equipment at real proportions --- */
  const padGroup = new THREE.Group();
  const gravel = new THREE.Mesh(new THREE.PlaneGeometry(96, 58), new THREE.MeshStandardMaterial({ color: 0x77705f, roughness: 1 }));
  gravel.rotation.x = -Math.PI / 2;
  gravel.position.y = 0.06;
  gravel.name = "gravel";
  padGroup.add(gravel);
  jack = createPumpjack();
  jack.group.position.set(-13, 0.05, 4);
  jack.group.rotation.y = -0.1;
  jack.setState(w.status === "AC" ? "pumping" : w.status === "PA" ? "down" : "idle");
  padGroup.add(jack.group);
  const battery = createBattery();
  battery.group.position.set(15, 0.05, -7);
  battery.group.rotation.y = 0.05;
  padGroup.add(battery.group);
  scene.add(padGroup);
  scene.userData.gravel = gravel;
  scene.userData.padGroup = padGroup;
  scene.userData.battery = battery;
  boreTop = jack.group.localToWorld(new THREE.Vector3(4.42, 1.45, 0));

  // spec callouts for blueprint mode
  for (const s of jack.spec) {
    if (!["01", "02", "07", "08", "10", "11"].includes(s.id)) continue;
    const obj = s.obj, off = new THREE.Vector3(...s.off);
    addCallout('<span class="n">' + s.id + "</span>" + s.name, () => obj.localToWorld(off.clone()), "", ["blueprint"]);
  }
  for (const s of battery.spec) {
    const obj = s.obj, off = new THREE.Vector3(...s.off);
    addCallout('<span class="n">' + s.id + "</span>" + s.name, () => obj.localToWorld(off.clone()), "", ["blueprint"]);
  }

  profileGroup = new THREE.Group();
  profileGroup.visible = false;
  scene.add(profileGroup);
  buildProfile();
  buildEarth();
  buildFlow();
  buildExploded();

  flyTo(new THREE.Vector3(31, 18, 33), new THREE.Vector3(0, 1, 0), 2100);
  resize();
  requestAnimationFrame(animate);
}

/* bore profile: real MD/TVD/lateral, schematic path (no survey in record) */
function buildProfile() {
  if (!profileGroup) return;
  while (profileGroup.children.length) profileGroup.remove(profileGroup.children[0]);
  callouts = callouts.filter((c) => { if (c.profile) { c.el.remove(); return false; } return true; });
  const c = activeComp;
  if (!c || !c.tvdFt || !c.mdFt) return;
  const tvd = c.tvdFt * FT2M, lat = (c.lateralFt || 0) * FT2M;
  const scale = Math.min(120 / Math.max(lat * 1.2, 300), 62 / (tvd * 1.08));
  const H = tvd * scale, W = lat * scale;
  const ox = -8, oz = 52; // stands south of the pad
  const pts = [];
  const kop = Math.max(H - 450 * scale, H * 0.55);
  for (let y = 0; y <= kop; y += H / 24) pts.push(new THREE.Vector3(ox, -y, oz));
  const curve = new THREE.QuadraticBezierCurve(
    new THREE.Vector2(0, -kop), new THREE.Vector2(0, -H), new THREE.Vector2(Math.min(450 * scale, W * 0.4), -H)
  );
  for (const p of curve.getPoints(14)) pts.push(new THREE.Vector3(ox + p.x, p.y, oz));
  pts.push(new THREE.Vector3(ox + W, -H, oz));
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color: 0xff7a29, transparent: true, opacity: 0.95 })
  );
  profileGroup.add(line);
  // depth ticks every 2000 ft
  const tickMat = new THREE.LineBasicMaterial({ color: 0x7f8fc9, transparent: true, opacity: 0.35 });
  for (let d = 2000; d < c.tvdFt; d += 2000) {
    const y = -d * FT2M * scale;
    const tick = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(ox - 3, y, oz), new THREE.Vector3(ox + W + 3, y, oz)]), tickMat);
    profileGroup.add(tick);
    const label = d.toLocaleString("en-US") + " FT";
    addCallout(label, () => new THREE.Vector3(ox - 4, y, oz), "dim", ["blueprint"]).profile = true;
  }
  addCallout((c.formation || "FORMATION") + " · TVD " + fmt(c.tvdFt) + " FT · LATERAL " + fmt(c.lateralFt) + " FT", () => new THREE.Vector3(ox + W, -H, oz), "dim", ["blueprint"]).profile = true;
  addCallout("BORE PROFILE · PATH SCHEMATIC · DEPTHS REAL", () => new THREE.Vector3(ox, 2.5, oz), "dim", ["blueprint"]).profile = true;
  profileGroup.visible = currentMode === "blueprint";
}

/* X-RAY earth: translucent strata, the target formation lit at its real
   depth, the bore as a glowing tube. Only the target formation is from
   record; the other strata are anonymous shading and labeled schematic. */
function borePathPoints() {
  const c = activeComp;
  if (!c || !c.tvdFt) return null;
  const tvd = c.tvdFt * FT2M, lat = (c.lateralFt || 0) * FT2M;
  const scale = 46 / tvd;
  const H = tvd * scale, W = lat * scale;
  const kop = Math.max(H - 450 * scale, H * 0.55);
  const pts = [new THREE.Vector3(boreTop.x, 0.4, boreTop.z)];
  for (let y = 0; y <= kop; y += H / 18) pts.push(new THREE.Vector3(boreTop.x, -y, boreTop.z));
  const curve = new THREE.QuadraticBezierCurve(
    new THREE.Vector2(0, -kop), new THREE.Vector2(0, -H), new THREE.Vector2(Math.min(450 * scale, W * 0.4), -H)
  );
  for (const p of curve.getPoints(12)) pts.push(new THREE.Vector3(boreTop.x + p.x, p.y, boreTop.z));
  pts.push(new THREE.Vector3(boreTop.x + W, -H, boreTop.z));
  return { pts, H, W, scale, tvdFt: c.tvdFt };
}
function buildEarth() {
  if (xrayGroup) { scene.remove(xrayGroup); }
  callouts = callouts.filter((c) => { if (c.earth) { c.el.remove(); return false; } return true; });
  xrayGroup = new THREE.Group();
  xrayGroup.visible = false;
  const bp = borePathPoints();
  if (!bp) { scene.add(xrayGroup); return; }
  const depth = bp.H * 1.22, cx = boreTop.x + bp.W * 0.42, cz = boreTop.z;
  const shades = [0x2a3342, 0x232b38, 0x1d2531, 0x171e29, 0x121822];
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    const h = depth / bands;
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(150, h, 104),
      new THREE.MeshBasicMaterial({ color: shades[i], transparent: true, opacity: 0.16, depthWrite: false })
    );
    band.position.set(cx, -h / 2 - i * h, cz);
    xrayGroup.add(band);
  }
  // target formation: lit band at the real TVD
  const target = new THREE.Mesh(
    new THREE.BoxGeometry(150, Math.max(300 * FT2M * bp.scale, 0.7), 104),
    new THREE.MeshBasicMaterial({ color: 0xff7a29, transparent: true, opacity: 0.3, depthWrite: false })
  );
  target.position.set(cx, -bp.H, cz);
  xrayGroup.add(target);
  // the bore, glowing
  const boreCurve = new THREE.CatmullRomCurve3(bp.pts);
  const tube = new THREE.Mesh(
    new THREE.TubeGeometry(boreCurve, 72, 0.17, 8),
    new THREE.MeshBasicMaterial({ color: 0xffa04d })
  );
  xrayGroup.add(tube);
  scene.userData.boreCurve = boreCurve;
  // depth ticks
  const tickMat = new THREE.LineBasicMaterial({ color: 0x7f8fc9, transparent: true, opacity: 0.4 });
  for (let d = 2000; d < bp.tvdFt; d += 2000) {
    const y = -d * FT2M * bp.scale;
    const tick = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(boreTop.x - 4, y, cz), new THREE.Vector3(boreTop.x + bp.W + 4, y, cz)]), tickMat);
    xrayGroup.add(tick);
    addCallout(d.toLocaleString("en-US") + " FT", () => new THREE.Vector3(boreTop.x - 5, y, cz), "dim", ["xray", "flow"]).earth = true;
  }
  addCallout((activeComp.formation || "TARGET") + " · TVD " + fmt(activeComp.tvdFt) + " FT", () => new THREE.Vector3(boreTop.x + bp.W, -bp.H, cz), "dim", ["xray", "flow"]).earth = true;
  addCallout("STRATA SCHEMATIC · TARGET FORMATION FROM RECORD · LATERAL AZIMUTH NOT IN RECORD, DRAWN EAST", () => new THREE.Vector3(cx, -depth - 2, cz), "dim", ["xray", "flow"]).earth = true;
  scene.add(xrayGroup);
}

/* FLOW: particles run the full path, toe to tank battery, stream mix from
   the completion's real water cut, speed scaled by its test oil rate. */
function buildFlow() {
  if (flowGroup) { scene.remove(flowGroup); flowGroup = null; flowParts = null; }
  const boreCurve = scene.userData.boreCurve;
  if (!boreCurve || !activeComp) return;
  const battery = scene.userData.battery;
  const sepW = battery.group.localToWorld(new THREE.Vector3(2.8, 1.4, 2.6));
  const tankW = battery.group.localToWorld(new THREE.Vector3(-4.6, 5.0, -1.6));
  const surf = [
    new THREE.Vector3(boreTop.x, 1.1, boreTop.z),
    new THREE.Vector3(boreTop.x + 3.5, 0.7, boreTop.z + 2.5),
    sepW, tankW,
  ];
  flowCurve = new THREE.CatmullRomCurve3([...boreCurve.points.slice().reverse(), ...surf]);
  const N = 430;
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const oil = new THREE.Color(0xff8c3a), gas = new THREE.Color(0xd8dde3), water = new THREE.Color(0x7f8fc9);
  const wc = activeComp.oil + activeComp.water > 0 ? activeComp.water / (activeComp.oil + activeComp.water) : 0.3;
  flowParts = [];
  for (let i = 0; i < N; i++) {
    const r = Math.random();
    const stream = r < 0.22 ? "gas" : r < 0.22 + (1 - 0.22) * wc ? "water" : "oil";
    const cc = stream === "gas" ? gas : stream === "water" ? water : oil;
    col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b;
    flowParts.push({ t: Math.random(), speed: 0.75 + Math.random() * 0.5, ox: (Math.random() - 0.5) * 0.22, oz: (Math.random() - 0.5) * 0.22 });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.6, vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
  flowGroup = new THREE.Group();
  flowGroup.add(points);
  flowGroup.visible = false;
  scene.add(flowGroup);
  scene.userData.flowPoints = points;
  scene.userData.flowRate = THREE.MathUtils.clamp((activeComp.oil || 600) / 2600, 0.35, 2.4);
}

/* EXPLODED: the completion stack pulled apart along the bore axis. Layer
   order and depths are the record's; the separation between layers is
   exaggerated so each layer can carry its own record next to it. */
function famColor(name) {
  const s = (name || "").toUpperCase();
  if (s.includes("WOODFORD")) return 0xff7a29;
  if (s.includes("MISSISSIPPIAN") || s.includes("CHESTER")) return 0x7f8fc9;
  return 0x8a94a6;
}
function buildExploded() {
  if (explodedGroup) scene.remove(explodedGroup);
  callouts = callouts.filter((c) => { if (c.exploded) { c.el.remove(); return false; } return true; });
  explodedGroup = new THREE.Group();
  explodedGroup.visible = false;
  const depthFt = (c) => c.tvdFt || c.mdFt || 0;
  const comps = data.completions.filter((c) => depthFt(c) > 0);
  if (!comps.length || !boreTop) {
    if (boreTop) {
      const bx0 = boreTop.x, bz0 = boreTop.z;
      addCallout("NO DEPTH DATA IN RECORD · EXPLODED NEEDS A TVD OR MD ON AT LEAST ONE COMPLETION", () => new THREE.Vector3(bx0, 6, bz0), "dim", ["exploded"]).exploded = true;
    }
    scene.add(explodedGroup);
    return;
  }
  const sorted = comps.slice().sort((a, b) => depthFt(a) - depthFt(b)); // shallow -> deep
  const maxTvdM = Math.max(...sorted.map((c) => depthFt(c) * FT2M), 1);
  const scale = 46 / maxTvdM;
  const GAP = 6;
  const bx = boreTop.x, bz = boreTop.z;
  const layerY = (c, i) => -(depthFt(c) * FT2M * scale) - i * GAP;
  const deepestY = layerY(sorted[sorted.length - 1], sorted.length - 1);
  scene.userData.explodedMidY = deepestY / 2;
  // surface slab the stack hangs from
  const surf = new THREE.Mesh(
    new THREE.BoxGeometry(150, 0.5, 104),
    new THREE.MeshBasicMaterial({ color: 0x2a3342, transparent: true, opacity: 0.32, depthWrite: false })
  );
  surf.position.set(bx + 12, 0.1, bz);
  explodedGroup.add(surf);
  // trunk line through every layer
  const trunk = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(bx, 1.6, bz), new THREE.Vector3(bx, deepestY, bz)]),
    new THREE.LineBasicMaterial({ color: 0xffa04d, transparent: true, opacity: 0.8 })
  );
  explodedGroup.add(trunk);
  const tickGeo = new THREE.BoxGeometry(0.28, 1.15, 8.4);
  sorted.forEach((c, i) => {
    const y = layerY(c, i);
    const W = (c.lateralFt || 0) * FT2M * scale;
    const active = c === activeComp;
    const color = famColor(c.formation);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: active ? 0.85 : 0.36, depthWrite: false });
    let endX = bx;
    if (W >= 3) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(W, 0.7, 8), mat);
      slab.position.set(bx + W / 2, y, bz);
      explodedGroup.add(slab);
      const edge = new THREE.LineSegments(
        new THREE.EdgesGeometry(slab.geometry),
        new THREE.LineBasicMaterial({ color: active ? 0xff7a29 : 0xe8eaed, transparent: true, opacity: active ? 0.95 : 0.4 })
      );
      edge.position.copy(slab.position);
      explodedGroup.add(edge);
      endX = bx + W;
      if (c.frac) {
        const tickMat = new THREE.MeshBasicMaterial({ color: 0x0a0f14, transparent: true, opacity: 0.55 });
        const ticks = Math.min(Math.floor(W / 2.1), 42);
        for (let tIdx = 0; tIdx < ticks; tIdx++) {
          const tick = new THREE.Mesh(tickGeo, tickMat);
          tick.position.set(bx + 1.2 + tIdx * 2.1, y, bz);
          explodedGroup.add(tick);
        }
      }
    } else {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 0.7, 40), mat);
      disc.position.set(bx, y, bz);
      explodedGroup.add(disc);
      endX = bx + 4;
    }
    const label = (c.formation || "UNKNOWN") + " · " + (c.tvdFt ? "TVD " : "MD ") + fmt(depthFt(c)) + " FT"
      + (c.lateralFt ? " · LAT " + fmt(c.lateralFt) + " FT" : " · VERTICAL")
      + " · OIL IP " + fmt(c.oil) + " BBL/D" + (c.frac ? " · FRAC" : "");
    const anchorX = endX, anchorY = y;
    addCallout(label, () => new THREE.Vector3(anchorX + 1.5, anchorY, bz), active ? "" : "dim", ["exploded"]).exploded = true;
  });
  addCallout("COMPLETION STACK · ORDER + DEPTHS FROM RECORD · SEPARATION EXAGGERATED", () => new THREE.Vector3(bx, 3.4, bz), "dim", ["exploded"]).exploded = true;
  scene.add(explodedGroup);
}

const XRAY_MAT = new THREE.MeshBasicMaterial({ wireframe: true, color: 0x8fa8d8, transparent: true, opacity: 0.4 });
function setEquipmentXray(on) {
  const pad = scene.userData.padGroup;
  if (!pad) return;
  pad.traverse((m) => {
    if (!m.isMesh) return;
    if (m.userData.origMat === undefined) m.userData.origMat = m.material;
    m.material = on ? XRAY_MAT : m.userData.origMat;
  });
}
let currentMode = "satellite";
const SUBS = {
  satellite: "ESRI WORLD IMAGERY · ZOOM 17 · PLSS GRID APPROXIMATE · SURFACE EQUIPMENT SCHEMATIC",
  blueprint: "SPEC TREATMENT · DEPTHS + LATERAL FROM OCC RECORD · BORE PATH SCHEMATIC, NO DIRECTIONAL SURVEY IN PUBLIC RECORD",
  xray: "CUTAWAY · STRATA SCHEMATIC · TARGET FORMATION + DEPTHS FROM RECORD · LATERAL AZIMUTH NOT IN RECORD, DRAWN EAST",
  flow: "PRODUCTION STREAM · PARTICLE SPEED SCALES WITH TEST OIL IP · STREAM MIX FROM THE COMPLETION'S WATER CUT",
  exploded: "COMPLETION STACK EXPLODED · LAYER ORDER + DEPTHS FROM RECORD · SEPARATION EXAGGERATED FOR LEGIBILITY · CLICK A COMPLETION IN THE STACK TO LIGHT ITS LAYER",
};
function applyModeVisibility() {
  const m = currentMode;
  satGroup.visible = m === "satellite";
  bpGroup.visible = m === "blueprint";
  profileGroup.visible = m === "blueprint";
  if (xrayGroup) xrayGroup.visible = m === "xray" || m === "flow";
  if (flowGroup) flowGroup.visible = m === "flow";
  if (explodedGroup) explodedGroup.visible = m === "exploded";
  setEquipmentXray(m === "xray");
  scene.userData.gravel.visible = m === "satellite" || m === "blueprint";
  scene.userData.gravel.material.color.set(m === "blueprint" ? 0x232a33 : 0x77705f);
  scene.background.set(m === "blueprint" ? 0x070d18 : m === "xray" || m === "exploded" ? 0x020409 : 0x04070a);
}
function setMode(mode) {
  currentMode = mode;
  document.querySelectorAll("#modes button").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  applyModeVisibility();
  for (const c of callouts) c.el.style.display = "none";
  $("stage-sub").textContent = SUBS[mode];
  if (mode === "xray" || mode === "flow") flyTo(new THREE.Vector3(38, 14, 52), new THREE.Vector3(boreTop ? boreTop.x + 8 : 0, -14, 0), 1700);
  if (mode === "exploded") flyTo(new THREE.Vector3((boreTop ? boreTop.x : 0) + 30, -4, (boreTop ? boreTop.z : 0) + 54), new THREE.Vector3((boreTop ? boreTop.x : 0) + 10, scene.userData.explodedMidY || -18, boreTop ? boreTop.z : 0), 1700);
  if (mode === "satellite") flyTo(new THREE.Vector3(31, 18, 33), new THREE.Vector3(0, 1, 0), 1700);
}
document.querySelectorAll("#modes button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

/* ---------------- loop ---------------- */
const projV = new THREE.Vector3();
function resize() {
  const stage = $("stage");
  if (!renderer || !stage.clientWidth) return;
  renderer.setSize(stage.clientWidth, stage.clientHeight);
  camera.aspect = stage.clientWidth / stage.clientHeight;
  camera.updateProjectionMatrix();
}
new ResizeObserver(() => resize()).observe($("stage"));
let last = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (jack) jack.update(dt);
  if (flowGroup && flowGroup.visible && flowParts && flowCurve) {
    const attr = scene.userData.flowPoints.geometry.getAttribute("position");
    const rate = 0.016 * (scene.userData.flowRate || 1);
    for (let i = 0; i < flowParts.length; i++) {
      const p = flowParts[i];
      p.t = (p.t + dt * rate * p.speed) % 1;
      const v = flowCurve.getPointAt(p.t);
      attr.setXYZ(i, v.x + p.ox, v.y, v.z + p.oz);
    }
    attr.needsUpdate = true;
  }
  for (let i = tweens.length - 1; i >= 0; i--) {
    const t = tweens[i];
    const k = Math.min((now - t.t0) / t.dur, 1);
    t.fn(easeInOut(k));
    if (k >= 1) tweens.splice(i, 1);
  }
  controls.update();
  const stage = $("stage");
  for (const c of callouts) {
    if (!c.modes.includes(currentMode)) { c.el.style.display = "none"; continue; }
    projV.copy(c.anchorFn()).project(camera);
    if (projV.z > 1) { c.el.style.opacity = "0"; c.el.style.display = ""; continue; }
    c.el.style.display = "";
    c.el.style.opacity = "1";
    const x = (projV.x * 0.5 + 0.5) * stage.clientWidth;
    const y = (-projV.y * 0.5 + 0.5) * stage.clientHeight;
    c.el.style.transform = "translate(-50%,-150%) translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px)";
  }
  renderer.render(scene, camera);
}

/* ---------------- boot ---------------- */
(async function boot() {
  if (!api) {
    $("stage-state").textContent = "No well specified. Open a well from the field view and choose its lease.";
    $("stage-state").classList.add("error");
    return;
  }
  try {
    const res = await fetch("/api/lease?api=" + encodeURIComponent(api));
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || "lease pull failed");
    data = body;
    activeComp = data.completions.slice().sort((a, b) => (b.mdFt || 0) - (a.mdFt || 0))[0] || null;
    renderRecord();
    renderCompletions();
    buildScene();
    setMode("satellite");
    $("stage-state").classList.add("hidden");
  } catch (err) {
    $("stage-state").textContent = "Lease pull failed: " + err.message + ". Reload to retry; if it repeats, the failure is real and worth reporting as shown.";
    $("stage-state").classList.add("error");
  }
})();
