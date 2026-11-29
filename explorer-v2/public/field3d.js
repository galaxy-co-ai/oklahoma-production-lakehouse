// Continental Explorer v2: the 3D field (slice 2).
// Structural, not decorative: an Oklahoma slab at true proportions, every
// Continental well an instanced pillar at its real coordinates, pillar height
// encoding oil IP, color encoding status (or formation family), county hubs as
// rings sized by well count. Camera choreography per the reference class:
// low hero angle rising to a three-quarter plan; selection flies the camera.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const STATUS_COLORS = { AC: "#3ddc97", PA: "#526099", ND: "#ffb224", SP: "#ffb224", EX: "#ffcf5c", TA: "#ffb224", NE: "#abb2b8" };
const SIGNAL = "#ff7a29";
const CENTER = { lon: -98.72, lat: 35.47 };
const SX = 10.82; // world units per degree lon
const SZ = 13.27; // world units per degree lat (true proportions at 35.5N)
const worldX = (lon) => (lon - CENTER.lon) * SX;
const worldZ = (lat) => (CENTER.lat - lat) * SZ;

function formationFamily(name) {
  if (!name) return "other";
  const n = name.toUpperCase();
  if (n.includes("WOODFORD")) return "woodford";
  if (n.includes("MISSISSIP") || n.includes("MISS'AN")) return "mississippian";
  return "other";
}
const FAMILY_COLORS = { woodford: "#ff7a29", mississippian: "#7f8fc9", other: "#5a6068" };

const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

export function createField3D({ wrap, wells, outline, onPick }) {
  const container = document.createElement("div");
  container.id = "gl";
  container.style.cssText = "position:absolute;inset:0;z-index:1;";
  wrap.appendChild(container);
  const labelLayer = document.createElement("div");
  labelLayer.id = "gl-labels";
  labelLayer.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:2;";
  wrap.appendChild(labelLayer);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x04070a);
  scene.fog = new THREE.Fog(0x020305, 150, 300);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 600);
  camera.position.set(-16, 5, 86);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minDistance = 6;
  controls.maxDistance = 190;
  controls.enabled = false;

  scene.add(new THREE.HemisphereLight(0xbdd0e8, 0x1a140e, 0.85));
  const key = new THREE.DirectionalLight(0xfff1dd, 1.6);
  key.position.set(-40, 70, 25);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x7f8fc9, 0.5);
  rim.position.set(50, 30, -60);
  scene.add(rim);

  // ---- ground plane (depth bed) ----
  const bed = new THREE.Mesh(
    new THREE.PlaneGeometry(420, 420),
    new THREE.MeshStandardMaterial({ color: 0x05080b, roughness: 1, metalness: 0 })
  );
  bed.rotation.x = -Math.PI / 2;
  bed.position.y = -0.78;
  scene.add(bed);

  // ---- state slab ----
  const shape = new THREE.Shape();
  outline.forEach(([lon, lat], i) => {
    const x = worldX(lon), y = (lat - CENTER.lat) * SZ;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  });
  shape.closePath();
  const slabGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.7, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 1 });
  slabGeo.rotateX(-Math.PI / 2);
  slabGeo.translate(0, -0.12, 0);
  const dotCanvas = document.createElement("canvas");
  dotCanvas.width = dotCanvas.height = 64;
  const dctx = dotCanvas.getContext("2d");
  dctx.fillStyle = "#0a1017"; dctx.fillRect(0, 0, 64, 64);
  dctx.fillStyle = "rgba(171,178,184,0.5)"; dctx.beginPath(); dctx.arc(32, 32, 2.2, 0, Math.PI * 2); dctx.fill();
  const dotTex = new THREE.CanvasTexture(dotCanvas);
  dotTex.wrapS = dotTex.wrapT = THREE.RepeatWrapping;
  dotTex.repeat.set(1 / 1.7, 1 / 1.7);
  const capMat = new THREE.MeshStandardMaterial({ map: dotTex, color: 0xbfc8d4, roughness: 0.95, metalness: 0.05 });
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x11161d, roughness: 0.85, metalness: 0.1 });
  const slab = new THREE.Mesh(slabGeo, [capMat, sideMat]);
  scene.add(slab);
  // signal edge line
  const edgePts = outline.map(([lon, lat]) => new THREE.Vector3(worldX(lon), 0.06, worldZ(lat)));
  edgePts.push(edgePts[0].clone());
  const edge = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(edgePts),
    new THREE.LineBasicMaterial({ color: new THREE.Color(SIGNAL), transparent: true, opacity: 0.4 })
  );
  scene.add(edge);

  // ---- wells: instanced pillars ----
  const list = wells.filter((w) => w.lat !== null && w.lon !== null);
  const maxOil = Math.max(...list.map((w) => w.oil || 0), 1);
  const heightOf = (w) => 0.45 + (w.oil ? (Math.log10(1 + w.oil) / Math.log10(1 + maxOil)) * 5.2 : 0);
  const pillarGeo = new THREE.BoxGeometry(0.17, 1, 0.17);
  pillarGeo.translate(0, 0.5, 0);
  const pillarMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.2 });
  const pillars = new THREE.InstancedMesh(pillarGeo, pillarMat, list.length);
  pillars.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  const dummy = new THREE.Object3D();
  const baseColors = new Float32Array(list.length * 3);
  const tmpColor = new THREE.Color();
  list.forEach((w, i) => {
    dummy.position.set(worldX(w.lon), 0, worldZ(w.lat));
    dummy.scale.set(1, heightOf(w), 1);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    pillars.setMatrixAt(i, dummy.matrix);
    tmpColor.set(STATUS_COLORS[w.status] || "#abb2b8");
    baseColors[i * 3] = tmpColor.r; baseColors[i * 3 + 1] = tmpColor.g; baseColors[i * 3 + 2] = tmpColor.b;
    w._h = heightOf(w);
  });
  pillars.instanceColor.needsUpdate = true;
  scene.add(pillars);

  // glow points at the tops of the strongest wells
  const glowWells = list.filter((w) => (w.oil || 0) >= 400);
  const glowPos = new Float32Array(glowWells.length * 3);
  glowWells.forEach((w, i) => {
    glowPos[i * 3] = worldX(w.lon); glowPos[i * 3 + 1] = w._h + 0.25; glowPos[i * 3 + 2] = worldZ(w.lat);
  });
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute("position", new THREE.BufferAttribute(glowPos, 3));
  const glow = new THREE.Points(glowGeo, new THREE.PointsMaterial({
    color: 0xffb37a, size: 1.5, sizeAttenuation: true, transparent: true, opacity: 0.75,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  scene.add(glow);

  // ---- county hubs ----
  const byCounty = new Map();
  for (const w of list) {
    if (!byCounty.has(w.county)) byCounty.set(w.county, { wells: [], sumLat: 0, sumLon: 0 });
    const c = byCounty.get(w.county);
    c.wells.push(w); c.sumLat += w.lat; c.sumLon += w.lon;
  }
  const hubs = [];
  const hubGroup = new THREE.Group();
  for (const [county, c] of byCounty) {
    if (c.wells.length < 40) continue;
    const lat = c.sumLat / c.wells.length, lon = c.sumLon / c.wells.length;
    const r = 1.1 + 0.5 * Math.sqrt(c.wells.length);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r - 0.09, r, 72),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(SIGNAL), transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(worldX(lon), 0.04, worldZ(lat));
    hubGroup.add(ring);
    const label = document.createElement("div");
    label.className = "hub-label";
    label.innerHTML = county + " <b>" + c.wells.length + "</b>";
    labelLayer.appendChild(label);
    hubs.push({ county, x: worldX(lon), z: worldZ(lat), ring, label, count: c.wells.length });
  }
  scene.add(hubGroup);

  // selection ring
  const selRing = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1.0, 48),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(SIGNAL), transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false })
  );
  selRing.rotation.x = -Math.PI / 2;
  selRing.visible = false;
  scene.add(selRing);

  // ---- tweens ----
  const tweens = [];
  function tween(dur, fn, done) { tweens.push({ t0: performance.now(), dur, fn, done }); }
  function flyTo(camPos, target, dur = 1300) {
    const p0 = camera.position.clone(), t0 = controls.target.clone();
    const p1 = camPos.clone(), t1 = target.clone();
    controls.enabled = false;
    tween(dur, (k) => {
      camera.position.lerpVectors(p0, p1, k);
      controls.target.lerpVectors(t0, t1, k);
    }, () => { controls.enabled = true; });
  }
  const PLAN_POS = new THREE.Vector3(0, 54, 62);
  const PLAN_TGT = new THREE.Vector3(0, 0, -2);
  // intro: low hero angle rising to plan
  flyTo(PLAN_POS, PLAN_TGT, 2400);

  // ---- state application ----
  let viewMode = "field", countyFilter = null, formationFilter = null, selected = null, labelsOn = true;
  function applyColors() {
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      let r, g, b;
      if (viewMode === "formations") {
        tmpColor.set(FAMILY_COLORS[formationFamily(w.formation)]);
        r = tmpColor.r; g = tmpColor.g; b = tmpColor.b;
      } else {
        r = baseColors[i * 3]; g = baseColors[i * 3 + 1]; b = baseColors[i * 3 + 2];
      }
      let f = 1;
      if (viewMode === "quality") f = 0.25;
      if (viewMode === "counties") f = 0.4;
      if (countyFilter && w.county !== countyFilter) f = Math.min(f, 0.1);
      if (formationFilter && w.formation !== formationFilter) f = Math.min(f, 0.07);
      if (selected && w !== selected) f = Math.min(f, 0.32);
      tmpColor.setRGB(r * f + 0.012 * (1 - f), g * f + 0.014 * (1 - f), b * f + 0.02 * (1 - f));
      pillars.setColorAt(i, tmpColor);
    }
    pillars.instanceColor.needsUpdate = true;
    for (const h of hubs) {
      h.ring.material.opacity = viewMode === "quality" ? 0.08 : viewMode === "counties" ? 0.55 : 0.3;
      h.label.style.display = labelsOn && viewMode !== "quality" ? "" : "none";
    }
    glow.material.opacity = viewMode === "quality" ? 0.15 : 0.75;
  }

  // ---- picking ----
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downAt = null;
  renderer.domElement.addEventListener("pointerdown", (e) => { downAt = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!downAt) return;
    const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
    downAt = null;
    if (moved > 5) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObject(pillars);
    if (hits.length && hits[0].instanceId !== undefined) onPick(list[hits[0].instanceId]);
  });

  // ---- resize + render loop ----
  function resize() {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(wrap);
  resize();

  const projV = new THREE.Vector3();
  function animate(now) {
    requestAnimationFrame(animate);
    for (let i = tweens.length - 1; i >= 0; i--) {
      const t = tweens[i];
      const k = Math.min((now - t.t0) / t.dur, 1);
      t.fn(easeInOut(k));
      if (k >= 1) { tweens.splice(i, 1); if (t.done) t.done(); }
    }
    controls.update();
    for (const h of hubs) {
      if (h.label.style.display === "none") continue;
      projV.set(h.x, 0.4, h.z).project(camera);
      if (projV.z > 1) { h.label.style.opacity = "0"; continue; }
      const x = (projV.x * 0.5 + 0.5) * wrap.clientWidth;
      const y = (-projV.y * 0.5 + 0.5) * wrap.clientHeight;
      h.label.style.opacity = "1";
      h.label.style.transform = "translate(-50%,-140%) translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px)";
    }
    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);

  return {
    applyState(appState) {
      viewMode = appState.view || "field";
      countyFilter = appState.county || null;
      formationFilter = appState.formation || null;
      selected = appState.selected || null;
      if (selected) {
        selRing.visible = true;
        selRing.position.set(worldX(selected.lon), 0.05, worldZ(selected.lat));
      } else selRing.visible = false;
      applyColors();
    },
    focus(well) {
      const tx = worldX(well.lon), tz = worldZ(well.lat);
      flyTo(new THREE.Vector3(tx + 7.5, 8.5, tz + 10.5), new THREE.Vector3(tx, 0.8, tz), 1250);
    },
    reset() { flyTo(PLAN_POS, PLAN_TGT, 1300); },
    top() { flyTo(new THREE.Vector3(0, 96, 0.01), new THREE.Vector3(0, 0, 0), 1300); },
    toggleLabels() { labelsOn = !labelsOn; applyColors(); return labelsOn; },
    setWells() { /* data is daily; scene rebuilds on next deploy if the set changes */ },
  };
}
