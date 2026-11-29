// Keystone viewer: the pumpjack alone on a Forge slab, audited from every
// angle. Spec layer = numbered callouts projected from the part anchors +
// dimension lines. States and the camera tour are the QA instruments.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createPumpjack, PUMPJACK_SPEC } from "./parts/pumpjack.js";

const stage = document.getElementById("stage");
const labelLayer = document.getElementById("labels");

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
stage.insertBefore(renderer.domElement, labelLayer);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04070a);
scene.fog = new THREE.Fog(0x020305, 60, 140);

const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
camera.position.set(14, 7.5, 15);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.set(0.4, 2.2, 0);
controls.maxPolarAngle = Math.PI * 0.52;
controls.minDistance = 4;
controls.maxDistance = 60;

scene.add(new THREE.HemisphereLight(0xbdd0e8, 0x1a140e, 0.85));
const key = new THREE.DirectionalLight(0xfff1dd, 1.7);
key.position.set(-14, 20, 9);
scene.add(key);
const rim = new THREE.DirectionalLight(0x7f8fc9, 0.55);
rim.position.set(16, 10, -18);
scene.add(rim);

// Forge slab: dark platform, dotted top, signal edge
const bed = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshStandardMaterial({ color: 0x05080b, roughness: 1 }));
bed.rotation.x = -Math.PI / 2;
bed.position.y = -0.42;
scene.add(bed);
const slabGeo = new THREE.BoxGeometry(15.5, 0.4, 8.6);
const dotCanvas = document.createElement("canvas");
dotCanvas.width = dotCanvas.height = 64;
const dg = dotCanvas.getContext("2d");
dg.fillStyle = "#0a1017"; dg.fillRect(0, 0, 64, 64);
dg.fillStyle = "rgba(171,178,184,0.4)"; dg.beginPath(); dg.arc(32, 32, 2.2, 0, Math.PI * 2); dg.fill();
const dotTex = new THREE.CanvasTexture(dotCanvas);
dotTex.wrapS = dotTex.wrapT = THREE.RepeatWrapping;
dotTex.repeat.set(9, 5);
const slab = new THREE.Mesh(slabGeo, new THREE.MeshStandardMaterial({ map: dotTex, color: 0xbfc8d4, roughness: 0.95 }));
slab.position.y = -0.2;
scene.add(slab);
const slabEdge = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(15.54, 0.4, 8.64)),
  new THREE.LineBasicMaterial({ color: 0xff7a29, transparent: true, opacity: 0.35 })
);
slabEdge.position.y = -0.2;
scene.add(slabEdge);

// the keystone
const jack = createPumpjack();
scene.add(jack.group);

// ---------- spec layer ----------
const specGroup = new THREE.Group();
scene.add(specGroup);
const lineMat = new THREE.LineBasicMaterial({ color: 0xff7a29, transparent: true, opacity: 0.75 });
function dimLine(points) {
  const geo = new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(...p)));
  specGroup.add(new THREE.Line(geo, lineMat));
}
// pad length, along the front edge
dimLine([[-6.2, 0.03, 3.15], [6.2, 0.03, 3.15]]);
dimLine([[-6.2, 0.03, 2.9], [-6.2, 0.03, 3.4]]);
dimLine([[6.2, 0.03, 2.9], [6.2, 0.03, 3.4]]);
// saddle height, at the side
dimLine([[1.7, 0, 1.15], [1.7, 4.9, 1.15]]);
dimLine([[1.45, 0, 1.15], [1.95, 0, 1.15]]);
dimLine([[1.45, 4.9, 1.15], [1.95, 4.9, 1.15]]);
// beam length, above the beam line
dimLine([[-2.95, 5.62, -0.9], [3.55, 5.62, -0.9]]);

const callouts = [];
function addCallout(html, anchorFn, cls) {
  const el = document.createElement("div");
  el.className = "callout" + (cls ? " " + cls : "");
  el.innerHTML = html;
  labelLayer.appendChild(el);
  callouts.push({ el, anchorFn });
  return el;
}
for (const s of jack.spec) {
  const obj = s.obj, off = new THREE.Vector3(...s.off);
  addCallout('<span class="n">' + s.id + "</span>" + s.name, () => obj.localToWorld(off.clone()));
}
addCallout("PAD 12.40 M", () => new THREE.Vector3(0, 0.1, 3.15), "dim");
addCallout("SADDLE 4.42 M", () => new THREE.Vector3(1.7, 4.95, 1.15), "dim");
addCallout("BEAM 6.60 M", () => new THREE.Vector3(0.3, 5.66, -0.9), "dim");

// parts sheet
document.getElementById("parts").innerHTML = PUMPJACK_SPEC.map(
  (s) => '<div class="part"><span class="n">' + s.id + "</span><b>" + s.name + "</b> · " + s.dims + "</div>"
).join("");

// ---------- state + tour ----------
let specOn = true;
document.getElementById("spec-toggle").addEventListener("click", (e) => {
  specOn = !specOn;
  e.currentTarget.classList.toggle("on", specOn);
  specGroup.visible = specOn;
  labelLayer.style.display = specOn ? "" : "none";
});
document.querySelectorAll("#states button").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#states button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    jack.setState(btn.dataset.state);
  });
});

const tweens = [];
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
function flyTo(pos, tgt, dur = 1500) {
  const p0 = camera.position.clone(), t0 = controls.target.clone();
  const p1 = pos.clone(), t1 = tgt.clone();
  tweens.push({ t0: performance.now(), dur, fn: (k) => { camera.position.lerpVectors(p0, p1, k); controls.target.lerpVectors(t0, t1, k); } });
}
const ANGLES = [
  [new THREE.Vector3(13.5, 6.5, 14.5), new THREE.Vector3(0.4, 2.2, 0)],   // front three-quarter (wellhead side)
  [new THREE.Vector3(0.6, 3.4, 19.5), new THREE.Vector3(0.2, 2.4, 0)],     // side profile: the linkage
  [new THREE.Vector3(-14.5, 7, -13), new THREE.Vector3(-0.4, 2.2, 0)],     // rear three-quarter (motor, gearbox)
  [new THREE.Vector3(0.01, 24, 0.01), new THREE.Vector3(0, 0, 0)],         // top plan
];
let tourTimer = null;
document.getElementById("tour").addEventListener("click", (e) => {
  if (tourTimer) { clearInterval(tourTimer); tourTimer = null; e.currentTarget.classList.remove("on"); return; }
  e.currentTarget.classList.add("on");
  let i = 0;
  const step = () => { flyTo(ANGLES[i % ANGLES.length][0], ANGLES[i % ANGLES.length][1], 1700); i++; };
  step();
  tourTimer = setInterval(step, 2600);
});
renderer.domElement.addEventListener("pointerdown", () => {
  if (tourTimer) { clearInterval(tourTimer); tourTimer = null; document.getElementById("tour").classList.remove("on"); }
});

// ---------- loop ----------
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);
resize();

const projV = new THREE.Vector3();
let last = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  jack.update(dt);
  for (let i = tweens.length - 1; i >= 0; i--) {
    const t = tweens[i];
    const k = Math.min((now - t.t0) / t.dur, 1);
    t.fn(easeInOut(k));
    if (k >= 1) tweens.splice(i, 1);
  }
  controls.update();
  if (specOn) {
    for (const c of callouts) {
      projV.copy(c.anchorFn()).project(camera);
      if (projV.z > 1) { c.el.style.opacity = "0"; continue; }
      const x = (projV.x * 0.5 + 0.5) * stage.clientWidth;
      const y = (-projV.y * 0.5 + 0.5) * stage.clientHeight;
      c.el.style.opacity = "1";
      c.el.style.transform = "translate(-50%,-150%) translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px)";
    }
  }
  renderer.render(scene, camera);
}
requestAnimationFrame(animate);
